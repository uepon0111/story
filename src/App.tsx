import { useEffect, useMemo, useRef, useState } from "react";
import {
useMutation,
useQueries,
useQuery,
useQueryClient,
} from "@tanstack/react-query";
import {
ArrowDownNarrowWide,
ArrowUpNarrowWide,
BookOpen,
CheckCircle2,
Check,
ChevronLeft,
ChevronRight,
Heart,
Home,
ImageOff,
Library,
List,
Loader2,
Pause,
Play,
RotateCcw,
Search,
Settings,
SkipBack,
SkipForward,
Square,
} from "lucide-react";
import { api, type ApiResponse } from "./api";

type Story = ApiResponse<typeof api, "getCatalog">["stories"][number];
type Episode = Story["episodes"][number];
type Region = "jp" | "en";
type Tab = "all" | "event" | "unit" | "fav";
type SortOrder = "asc" | "desc";
type Screen = "home" | "list" | "settings";

const UNITS: Record<
  string,
  { jp: string; en: string; color: string; soft: string }
> = {
  light_sound: { jp: "Leo/need", en: "Leo/need", color: "#4455dd", soft: "#e6e9fb" },
  idol: { jp: "MORE MORE JUMP！", en: "MORE MORE JUMP!", color: "#5dbb1f", soft: "#ebf7dd" },
  street: { jp: "Vivid BAD SQUAD", en: "Vivid BAD SQUAD", color: "#ee1166", soft: "#fde3ee" },
  theme_park: {
    jp: "ワンダーランズ×ショウタイム",
    en: "Wonderlands×Showtime",
    color: "#e08600",
    soft: "#fdf0da",
  },
  school_refusal: {
    jp: "25時、ナイトコードで。",
    en: "Nightcord at 25:00",
    color: "#884499",
    soft: "#f1e6f5",
  },
  piapro: { jp: "バーチャル・シンガー", en: "VIRTUAL SINGER", color: "#b39b00", soft: "#faf3d3" },
};

const SPEAKER_COLORS = [
  "#008fc4", "#e05299", "#5dbb1f", "#e08600", "#7a5fd0",
  "#d0503c", "#2a9d8f", "#b07d2b", "#5b7fb8", "#c24d7d",
];

// Official character colors, keyed by game character id (master DB
// gameCharacters order). Used for speaker names, icon rings and accents.
const CHARA_COLORS: Record<number, string> = {
  1: "#33AAEE", // 一歌
  2: "#FFDD44", // 咲希
  3: "#EE6666", // 穂波
  4: "#BBDD22", // 志歩
  5: "#FFCCAA", // みのり
  6: "#99CCFF", // 遥
  7: "#FFAACC", // 愛莉
  8: "#99EEDD", // 雫
  9: "#FF6699", // こはね
  10: "#00BBDD", // 杏
  11: "#FF7722", // 彰人
  12: "#0077DD", // 冬弥
  13: "#FFBB00", // 司
  14: "#FF66BB", // えむ
  15: "#33DD99", // 寧々
  16: "#BB88EE", // 類
  17: "#BB6688", // 奏
  18: "#8888CC", // まふゆ
  19: "#CCAA88", // 絵名
  20: "#DDAACC", // 瑞希
  21: "#33CCBB", // ミク
  22: "#FFCC11", // リン
  23: "#FFEE11", // レン
  24: "#FFBBCC", // ルカ
  25: "#DD4444", // MEIKO
  26: "#3366CC", // KAITO
};

function charaIconUrl(characterId: number): string {
  return `https://raw.githubusercontent.com/Sekai-World/sekai-viewer/dev/src/assets/chara_icons/chr_ts_${characterId}.png`;
}

// Many character colors are pale yellows/pastels that are unreadable as text
// on white, so speaker names use the same hue darkened to a capped lightness.
function readableColor(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
  }
  const capped = Math.min(l, 0.34);
  return `hsl(${Math.round(h)}, ${Math.round(s * 100)}%, ${Math.round(capped * 100)}%)`;
}

function unitMeta(code: string | null) {
  if (!code) return null;
  if (code === "mixed")
    return { jp: "混合", en: "Mixed", color: "#64798a", soft: "#eef2f5" };
  return UNITS[code] ?? { jp: code, en: code, color: "#64798a", soft: "#eef2f5" };
}

// Each story has exactly one unit value: its focus unit code (resolved
// server-side from eventStoryUnits plus a verified correction table), or
// "mixed" for shuffle events. Filtering is an exact match on that single
// value, so mixed events appear only under "mixed" or "all", never under
// a specific unit.
function matchesUnitFilter(s: Story, filter: string): boolean {
  if (filter === "all") return true;
  return (s.unit ?? "mixed") === filter;
}

function UnitChips({
  story,
  region,
  detail,
}: {
  story: Story;
  region: Region;
  detail?: boolean;
}) {
  const jp = region === "jp";
  // Exactly one chip per story: its focus unit, or "混合 / Mixed" for
  // shuffle events. No sub-unit chips are shown.
  const meta = unitMeta(story.unit ?? (story.kind === "event" ? "mixed" : null));
  if (!meta) return null;
  return (
    <span
      className={
        detail
          ? "rounded-full px-3 py-1 font-bold text-white"
          : "rounded-full px-2.5 py-0.5 text-xs font-bold"
      }
      style={
        detail
          ? { background: meta.color }
          : { background: meta.soft, color: meta.color }
      }
    >
      {jp ? meta.jp : meta.en}
    </span>
  );
}

function fmtDate(ms: number | null, region: Region): string {
  if (ms == null) return "";
  try {
    return new Intl.DateTimeFormat(region === "jp" ? "ja-JP" : "en-US", {
      year: "numeric",
      month: "short",
      day: "numeric",
      timeZone: "Asia/Tokyo",
    }).format(new Date(ms));
  } catch {
    return new Date(ms).toLocaleDateString();
  }
}

function loadPref<T extends string>(key: string, fallback: T): T {
  try {
    const v = window.localStorage.getItem(key);
    return v ? (v as T) : fallback;
  } catch {
    return fallback;
  }
}

function savePref(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* ignore */
  }
}


type NavTarget = "home" | "library" | "settings" | "fav";

// Shared chrome (mock v2): sticky white top bar with brand + desktop nav,
// and a fixed 4-item bottom nav on phones. No emoji; lucide icons only.
function TopBar({
  screen,
  tab,
  onNav,
  jp,
  t,
}: {
  screen: Screen;
  tab: Tab;
  onNav: (target: NavTarget) => void;
  jp: boolean;
  t: { home: string; library: string; favs: string; settings: string };
}) {
  const items = [
    { key: "home", label: t.home, icon: Home },
    { key: "library", label: t.library, icon: Library },
    { key: "fav", label: t.favs, icon: Heart },
    { key: "settings", label: t.settings, icon: Settings },
  ] as const;
  return (
    <header className="sticky top-0 z-40 border-b border-[var(--border)] bg-white/85 pt-safe backdrop-blur">
      <div className="mx-auto flex h-16 w-full max-w-6xl items-center gap-3 px-4 sm:px-8">
        <button
          type="button"
          onClick={() => onNav("home")}
          className="flex min-w-0 items-center gap-2.5 text-left"
          aria-label={t.home}
        >
          <span
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[11px] font-display text-lg font-extrabold text-white"
            style={{
              background:
                "linear-gradient(135deg, #33ccbb, #6c5ce7 55%, #ff88bb)",
            }}
          >
            S
          </span>
          <span className="min-w-0">
            <span className="block whitespace-nowrap font-display text-base font-extrabold leading-tight">
              {jp ? "セカイ ストーリー" : "Sekai Story"}
            </span>
            <span className="block text-[10px] font-bold tracking-[0.14em] text-[var(--dim)]">
              PROJECT SEKAI STORY
            </span>
          </span>
        </button>
        <nav className="ml-2 hidden gap-1 md:flex" aria-label={t.library}>
          {items.map(({ key, label }) => {
            const active =
              (key === "home" && screen === "home") ||
              (key === "library" && screen === "list" && tab !== "fav") ||
              (key === "fav" && screen === "list" && tab === "fav") ||
              (key === "settings" && screen === "settings");
            return (
              <button
                key={key}
                type="button"
                aria-current={active ? "page" : undefined}
                onClick={() => onNav(key)}
                className={`whitespace-nowrap rounded-full px-4 py-2 text-sm font-bold transition ${
                  active
                    ? "bg-[var(--text)] text-white"
                    : "text-[var(--dim)] hover:bg-[var(--surface-soft)]"
                }`}
              >
                {label}
              </button>
            );
          })}
        </nav>
        <div className="ml-auto flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => onNav("settings")}
            aria-label={t.settings}
            aria-pressed={screen === "settings"}
            className={`flex h-11 w-11 items-center justify-center rounded-full bg-[var(--surface)] ring-1 ring-[var(--border)] transition ${
              screen === "settings" ? "text-[var(--accent-strong)] ring-[var(--accent)]" : "text-[var(--text)]"
            }`}
          >
            <Settings size={20} />
          </button>
        </div>
      </div>
    </header>
  );
}

function BottomNav({
  screen,
  tab,
  onNav,
  t,
}: {
  screen: Screen;
  tab: Tab;
  onNav: (target: NavTarget) => void;
  t: { home: string; library: string; favs: string; settings: string };
}) {
  const items = [
    { key: "home", label: t.home, icon: Home },
    { key: "library", label: t.library, icon: Library },
    { key: "fav", label: t.favs, icon: Heart },
    { key: "settings", label: t.settings, icon: Settings },
  ] as const;
  return (
    <nav className="fixed inset-x-0 bottom-0 z-50 border-t border-[var(--border)] bg-white/92 pb-safe backdrop-blur md:hidden">
      <div className="mx-auto flex max-w-[520px]">
        {items.map(({ key, label, icon: Icon }) => {
          const active =
            (key === "home" && screen === "home") ||
            (key === "library" && screen === "list" && tab !== "fav") ||
            (key === "fav" && screen === "list" && tab === "fav") ||
            (key === "settings" && screen === "settings");
          return (
            <button
              key={key}
              type="button"
              aria-current={active ? "page" : undefined}
              onClick={() => onNav(key)}
              className={`flex min-h-[58px] flex-1 flex-col items-center justify-center gap-0.5 whitespace-nowrap px-1 py-2 text-[11px] font-bold ${
                active ? "text-[var(--accent-strong)]" : "text-[var(--dim)]"
              }`}
            >
              <Icon size={21} />
              {label}
            </button>
          );
        })}
      </div>
    </nav>
  );
}

export function App() {
  const queryClient = useQueryClient();
  // Server and language are independent settings (mock v2):
  //  - server ("jp" | "en") picks the data source: JP master DB + JP
  //    assets, or the global (EN) master DB + EN assets. Story titles
  //    and dialogue text therefore follow the server's language.
  //  - lang ("jp" | "en") picks only the interface language (buttons,
  //    labels, unit names, dates). Existing users keep their previous
  //    region as both defaults.
  const [server, setServer] = useState<Region>(() =>
    loadPref<Region>("sekai-region", "jp"),
  );
  const [lang, setLang] = useState<Region>(() =>
    loadPref<Region>("sekai-lang", loadPref<Region>("sekai-region", "jp")),
  );
  const [screen, setScreen] = useState<Screen>("home");
  const [sort, setSort] = useState<SortOrder>(() => loadPref<SortOrder>("sekai-sort", "asc"));
  const [tab, setTab] = useState<Tab>("event");
  const [unitFilter, setUnitFilter] = useState<string>("all");
  const [query, setQuery] = useState("");
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [episodeIdx, setEpisodeIdx] = useState<number | null>(null);
  const [continuous, setContinuous] = useState(false);

  useEffect(() => savePref("sekai-region", server), [server]);
  useEffect(() => savePref("sekai-lang", lang), [lang]);
  useEffect(() => savePref("sekai-sort", sort), [sort]);
  useEffect(() => {
    setSelectedKey(null);
    setEpisodeIdx(null);
    setContinuous(false);
  }, [server]);

  const catalog = useQuery({
    queryKey: ["catalog", server],
    queryFn: () => api.getCatalog({ region: server }),
  });
  const favorites = useQuery({
    queryKey: ["favorites"],
    queryFn: () => api.listFavorites({}),
  });
  const favSet = useMemo(
    () => new Set(favorites.data?.favKeys ?? []),
    [favorites.data],
  );

  const favMutation = useMutation({
    mutationFn: async (args: { favKey: string; favorite: boolean }) =>
      await api.toggleFavorite(args),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["favorites"] });
    },
    onError: () => {
      void queryClient.invalidateQueries({ queryKey: ["favorites"] });
    },
  });

  const stories = useMemo(() => catalog.data?.stories ?? [], [catalog.data]);

  const sortedEvents = useMemo(() => {
    const list = stories.filter((s) => s.kind === "event");
    list.sort((a, b) => {
      const d = (a.startAt ?? 0) - (b.startAt ?? 0);
      return sort === "asc" ? d : -d;
    });
    return list;
  }, [stories, sort]);

  const sortedUnits = useMemo(() => {
    const list = stories.filter((s) => s.kind === "unit");
    list.sort((a, b) => {
      const d =
        (a.unitSeq ?? 0) - (b.unitSeq ?? 0) ||
        (a.chapterNo ?? 0) - (b.chapterNo ?? 0);
      return sort === "asc" ? d : -d;
    });
    return list;
  }, [stories, sort]);

  const selected: Story | null = useMemo(
    () => stories.find((s) => s.storyKey === selectedKey) ?? null,
    [stories, selectedKey],
  );

  const q = query.trim().toLowerCase();
  const matchesQuery = (s: Story) =>
    q === "" ||
    s.title.toLowerCase().includes(q) ||
    (s.outline ?? "").toLowerCase().includes(q) ||
    s.episodes.some((e) => e.title.toLowerCase().includes(q));

  const visibleEvents = sortedEvents.filter(
    (s) => matchesUnitFilter(s, unitFilter) && matchesQuery(s),
  );
  const visibleUnits = sortedUnits.filter(
    (s) => matchesUnitFilter(s, unitFilter) && matchesQuery(s),
  );
  const visibleFavs = useMemo(() => {
    const favs = stories.filter(
      (s) =>
        favSet.has(s.storyKey) &&
        matchesUnitFilter(s, unitFilter) &&
        matchesQuery(s),
    );
    favs.sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === "event" ? -1 : 1;
      const ka = a.kind === "event" ? (a.startAt ?? 0) : (a.unitSeq ?? 0) * 100 + (a.chapterNo ?? 0);
      const kb = b.kind === "event" ? (b.startAt ?? 0) : (b.unitSeq ?? 0) * 100 + (b.chapterNo ?? 0);
      return sort === "asc" ? ka - kb : kb - ka;
    });
    return favs;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stories, favSet, q, sort, unitFilter]);

  // unitCounts is a hook: it MUST live above the early returns below
  // (detail / reader / continuous views). A hook declared after an
  // early return changes the hook count between renders and React
  // unmounts the whole app with "Rendered fewer hooks than expected".
  const unitCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const st of stories) {
      const code = st.unit ?? "mixed";
      counts.set(code, (counts.get(code) ?? 0) + 1);
    }
    return counts;
  }, [stories]);

  const jp = lang === "jp";
  const t = {
    searchPh: jp ? "タイトル・あらすじで検索" : "Search titles & outlines",
    events: jp ? "イベント" : "Events",
    units: jp ? "ユニット" : "Units",
    favs: jp ? "お気に入り" : "Favorites",
    allUnits: jp ? "すべてのユニット" : "All units",
    mixed: jp ? "混合" : "Mixed",
    oldest: jp ? "古い順" : "Oldest first",
    newest: jp ? "新しい順" : "Newest first",
    episodes: jp ? "話" : "episodes",
    noFav: jp ? "まだお気に入りがありません。カードのハートから追加できます。" : "No favorites yet. Tap the heart on any story card.",
    noResults: jp ? "条件に合うストーリーが見つかりませんでした。" : "No stories match your filters.",
    loading: jp ? "読み込み中…" : "Loading…",
    loadError: jp ? "一覧の読み込みに失敗しました。" : "Failed to load the catalog.",
    retry: jp ? "再試行" : "Retry",
    emptyCatalog: jp
      ? "ストーリーが取得できませんでした。再試行してください。"
      : "No stories could be loaded. Please retry.",
    outline: jp ? "あらすじ" : "Outline",
    period: jp ? "開催期間" : "Period",
    back: jp ? "一覧へ戻る" : "Back to list",
    prevEp: jp ? "前の話" : "Previous",
    nextEp: jp ? "次の話" : "Next",
    readError: jp ? "本文を読み込めませんでした。" : "Could not load this episode.",
    autoPlay: jp ? "自動再生" : "Auto play",
    pause: jp ? "一時停止" : "Pause",
    resume: jp ? "再開" : "Resume",
    stop: jp ? "停止" : "Stop",
    prevLine: jp ? "前へ" : "Prev",
    nextLine: jp ? "次へ" : "Next",
    replay: jp ? "もう一度" : "Replay",
    fromStart: jp ? "最初から再生" : "Play from start",
    finishedMsg: jp ? "再生が終了しました" : "Playback finished",
    playingVoice: jp ? "セリフを再生中" : "Playing voice",
    playingSe: jp ? "効果音を再生中" : "Playing sound effect",
    preparing: jp ? "音声を準備中…" : "Preparing audio…",
    loadAudio: jp ? "音声を読み込み中" : "Loading audio",
    loadDone: jp ? "読み込み完了" : "Loading complete",
    loadCancel: jp ? "読み込みをキャンセル" : "Cancel loading",
    loadFailedNote: jp
      ? "件は取得できませんでした（再生時にスキップします）"
      : "could not be loaded (skipped during playback)",
    nowLoading: jp ? "読み込み中" : "Loading",
    filesUnit: jp ? "ファイル" : "files",
    lineWord: jp ? "セリフ" : "Line",
    seWord: jp ? "効果音" : "Sound effect",
    playLine: jp ? "このセリフを再生" : "Play this line",
    stopLine: jp ? "再生を止める" : "Stop playback",
    audioLabel: jp ? "音声再生" : "Audio playback",
    autoHint: jp
      ? "押すと、まずこの話の音声（ボイスと効果音）をすべて読み込んで1本の音声にまとめてから、シナリオの順番に再生を開始します。音声のない・取得できない行は短い間隔でスキップします（BGMは含みません）。画面を消したり他のアプリを開いたりしても再生は続きます。"
      : "On tap, all of this episode's audio (voices and sound effects) is loaded first and merged into a single track, then playback starts in scenario order. Lines with no audio, or whose audio cannot be loaded, are skipped after a short pause (BGM not included). Playback continues even if you turn off the screen or switch apps.",
    watchAll: jp ? "全話連続で見る" : "Watch all episodes",
    playAll: jp ? "全話連続再生" : "Play all episodes",
    epList: jp ? "話一覧" : "Episodes",
    playFromEp: jp ? "この話から再生" : "Play from this episode",
    playFromLine: jp ? "ここから連続再生" : "Play continuously from here",
    loadingNextEp: jp
      ? "次の話の音声を読み込み中…"
      : "Loading the next episode's audio…",
    allFinishedMsg: jp
      ? "全話の再生が終了しました"
      : "Finished playing all episodes",
    continuousHint: jp
      ? "押すと、第1話から最後の話まで連続で再生します。各話の音声（ボイスと効果音）は話ごとに読み込んで1本にまとめられ、次の話の音声は前の話の再生中に先読みします。音声のない・取得できない行は短い間隔でスキップします（BGMは含みません）。画面を消したり他のアプリを開いたりしても再生は続きます。"
      : "Plays every episode in order, from the first to the last. Each episode's audio (voices and sound effects) is loaded and merged into a single track, and the next episode's audio is preloaded while the current one plays. Lines with no audio, or whose audio cannot be loaded, are skipped after a short pause (BGM not included). Playback continues even if you turn off the screen or switch apps.",
    home: jp ? "ホーム" : "Home",
    library: jp ? "ライブラリ" : "Library",
    settings: jp ? "設定" : "Settings",
    homeTitle: jp ? "読みたい物語に、迷わずたどり着く。" : "Find the story you want, without getting lost.",
    homeSub: jp
      ? "イベントストーリーとユニットストーリーを、ひとつの場所で。続きから読む、ユニットで探す、お気に入りを集める。"
      : "Event stories and unit stories, all in one place. Pick up where you left off, browse by unit, or collect favorites.",
    searchAll: jp ? "ストーリー名・キーワードで検索" : "Search by story title or keyword",
    newStories: jp ? "新着ストーリー" : "New stories",
    viewAll: jp ? "すべて見る" : "View all",
    unitsBrowse: jp ? "ユニットから探す" : "Browse by unit",
    serverLabel: jp ? "サーバー" : "Server",
    langLabel: jp ? "表示言語" : "Language",
    jpServer: jp ? "日本サーバー" : "Japanese server",
    globalServer: jp ? "グローバルサーバー" : "Global server",
    jpLang: jp ? "日本語" : "Japanese",
    enLang: jp ? "English" : "English",
    currentServer: jp ? "現在のサーバー" : "Current server",
    currentLang: jp ? "現在の表示言語" : "Current language",
    serverNote: jp
      ? "ストーリーのタイトルと本文は、選んだサーバーの言語で表示されます。"
      : "Story titles and text are shown in the selected server's language.",
    langNote: jp
      ? "表示言語は画面の表示だけを切り替えます。サーバーは変わりません。"
      : "Language changes only the interface language. The server stays the same.",
    settingsDesc: jp
      ? "サーバーと表示言語は、それぞれ個別に変更できます。一方を変えても、もう一方は変わりません。"
      : "Server and language can each be changed independently. Changing one does not change the other.",
    allTypes: jp ? "すべて" : "All",
    favCount: jp ? "件のお気に入り" : "favorites",
    readFirst: jp ? "最初から読む" : "Read from the start",
    favAdd: jp ? "お気に入り" : "Favorite",
    favAdded: jp ? "お気に入り済み" : "Favorited",
  };

  const toggleFav = (s: Story) =>
    favMutation.mutate({ favKey: s.storyKey, favorite: !favSet.has(s.storyKey) });

  const goNav = (target: NavTarget) => {
    if (target === "fav") {
      setTab("fav");
      setScreen("list");
    } else if (target === "library") {
      setTab("all");
      setScreen("list");
    } else {
      setScreen(target);
    }
  };


  // ------------------------------------------------- continuous (all eps)
  if (selected && continuous) {
    return (
      <ContinuousReader
        key={`${server}:${selected.storyKey}`}
        story={selected}
        region={server}
        lang={lang}
        isFav={favSet.has(selected.storyKey)}
        onToggleFav={() => toggleFav(selected)}
        onBack={() => setContinuous(false)}
        t={t}
      />
    );
  }

  // ------------------------------------------------------------- reader view
  if (selected && episodeIdx != null) {
    const ep = selected.episodes[episodeIdx];
    if (ep) {
      return (
        <Reader
          story={selected}
          episode={ep}
          episodeIdx={episodeIdx}
          region={server}
          lang={lang}
          isFav={favSet.has(selected.storyKey)}
          onToggleFav={() => toggleFav(selected)}
          onBack={() => setEpisodeIdx(null)}
          onPrev={episodeIdx > 0 ? () => setEpisodeIdx(episodeIdx - 1) : null}
          onNext={
            episodeIdx < selected.episodes.length - 1
              ? () => setEpisodeIdx(episodeIdx + 1)
              : null
          }
          t={t}
        />
      );
    }
  }

  // ------------------------------------------------------------- detail view
  if (selected) {
    const meta = unitMeta(selected.unit);
    return (
      <div className="min-h-screen bg-[var(--bg)]">
        <TopBar screen="list" tab={tab} onNav={goNav} jp={jp} t={t} />
        <div className="mx-auto w-full max-w-3xl px-4 pb-28 md:pb-16">
          <button
            type="button"
            onClick={() => {
              setSelectedKey(null);
              setContinuous(false);
            }}
            className="mt-4 inline-flex items-center gap-1 rounded-full bg-[var(--surface)] px-4 py-2 text-sm font-bold text-[var(--accent-strong)] shadow-sm ring-1 ring-[var(--border)]"
          >
            <ChevronLeft size={18} /> {t.back}
          </button>

          {(selected.bannerUrl ?? selected.episodes[0]?.imageUrl) && (
            <Thumb
              src={selected.bannerUrl ?? selected.episodes[0]?.imageUrl ?? null}
              alt={selected.title}
              className="mt-4 h-44 w-full rounded-[var(--radius)] object-cover shadow-sm sm:h-60"
              tint={meta ? meta.soft : "var(--surface-soft)"}
            />
          )}

          <div
            className="mt-4 rounded-[var(--radius)] p-5"
            style={{ background: meta ? meta.soft : "var(--surface-soft)" }}
          >
            <h1 className="font-display text-2xl font-extrabold leading-snug">
              {selected.title}
            </h1>
            <div className="mt-3 flex flex-wrap items-center gap-2 text-sm text-[var(--dim)]">
              <UnitChips story={selected} region={lang} detail />
              {selected.kind === "event" && selected.startAt != null && (
                <span>
                  {t.period}: {fmtDate(selected.startAt, lang)} –{" "}
                  {fmtDate(selected.closedAt, lang)}
                </span>
              )}
              <span>
                {selected.episodes.length} {t.episodes}
              </span>
            </div>
            {selected.outline && (
              <div className="mt-4 rounded-xl bg-white/70 p-4">
                <p className="text-xs font-bold uppercase tracking-wider text-[var(--dim)]">
                  {t.outline}
                </p>
                <p className="mt-1 whitespace-pre-line text-[15px] leading-relaxed">
                  {selected.outline}
                </p>
              </div>
            )}
          </div>

          <div className="mt-5 grid grid-cols-1 gap-2 sm:grid-cols-3">
            <button
              type="button"
              onClick={() => setEpisodeIdx(0)}
              className="inline-flex min-h-12 w-full items-center justify-center gap-2 whitespace-nowrap rounded-full bg-[var(--accent)] px-4 py-3 font-display text-[15px] font-extrabold text-white shadow-sm transition hover:bg-[var(--accent-strong)]"
            >
              <Play size={18} />
              {t.readFirst}
            </button>
            <button
              type="button"
              onClick={() => setContinuous(true)}
              className="inline-flex min-h-12 w-full items-center justify-center gap-2 whitespace-nowrap rounded-full bg-[var(--text)] px-4 py-3 font-display text-[15px] font-extrabold text-white shadow-sm transition"
            >
              <BookOpen size={18} />
              {t.watchAll}
              <span className="text-[13px] font-bold text-white/85">
                {jp
                  ? `第1話〜第${selected.episodes.length}話`
                  : `1–${selected.episodes.length}`}
              </span>
            </button>
            <button
              type="button"
              aria-pressed={favSet.has(selected.storyKey)}
              onClick={() => toggleFav(selected)}
              className="inline-flex min-h-12 w-full items-center justify-center gap-2 whitespace-nowrap rounded-full bg-[var(--surface)] px-4 py-3 text-[15px] font-bold text-[var(--accent-strong)] shadow-sm ring-1 ring-[var(--border)] transition"
            >
              <Heart
                size={18}
                style={{ color: "var(--pink)" }}
                fill={favSet.has(selected.storyKey) ? "var(--pink)" : "none"}
              />
              {favSet.has(selected.storyKey) ? t.favAdded : t.favAdd}
            </button>
          </div>

          <h2 className="mt-6 flex items-center gap-2 font-display text-lg font-bold">
            <BookOpen size={20} className="text-[var(--accent-strong)]" />
            {jp ? "エピソード" : "Episodes"}
          </h2>
          <ol className="mt-3 space-y-2">
            {selected.episodes.map((ep, i) => (
              <li key={ep.scenarioId}>
                <button
                  type="button"
                  onClick={() => setEpisodeIdx(i)}
                  className="flex w-full items-center gap-3 rounded-[var(--radius)] bg-[var(--surface)] px-4 py-3 text-left shadow-sm ring-1 ring-[var(--border)] transition hover:ring-[var(--accent)]"
                >
                  <EpisodeThumb
                    episode={ep}
                    color={meta ? meta.color : "var(--accent)"}
                  />
                  <span className="min-w-0 flex-1">
                    {ep.label && (
                      <span className="block text-xs font-bold text-[var(--dim)]">
                        {ep.label}
                      </span>
                    )}
                    <span className="block truncate font-bold">{ep.title}</span>
                  </span>
                  <ChevronRight size={18} className="shrink-0 text-[var(--dim)]" />
                </button>
              </li>
            ))}
          </ol>
        </div>
        <BottomNav screen="list" tab={tab} onNav={goNav} t={t} />
      </div>
    );
  }

  // --------------------------------------------------------------- list view
  const listForTab =
    tab === "event"
      ? visibleEvents
      : tab === "unit"
        ? visibleUnits
        : tab === "fav"
          ? visibleFavs
          : [...visibleEvents, ...visibleUnits];

  const openStory = (st: Story) => {
    setSelectedKey(st.storyKey);
    setEpisodeIdx(null);
    setContinuous(false);
  };

  // ------------------------------------------------------------------ home
  if (screen === "home") {
    const newest = [...sortedEvents].reverse().slice(0, 6);
    const favPreview = visibleFavs.slice(0, 3);
    const unitCards: { code: string; jp: string; en: string; color: string; soft: string }[] = [
      ...Object.entries(UNITS).map(([code, m]) => ({
        code,
        jp: m.jp,
        en: m.en,
        color: m.color,
        soft: m.soft,
      })),
      { code: "mixed", jp: t.mixed, en: "Mixed", color: "#64798a", soft: "#eef2f5" },
    ];
    return (
      <div className="min-h-screen bg-[var(--bg)]">
        <TopBar screen={screen} tab={tab} onNav={goNav} jp={jp} t={t} />
        <main className="mx-auto w-full max-w-6xl px-4 pb-28 pt-2 md:pb-16 sm:px-8">
          <div className="pt-8">
            <h1 className="text-[clamp(28px,5vw,44px)] font-black leading-[1.3] tracking-[-0.01em]">
              {jp ? (
                <>
                  読みたい物語に、
                  <span className="bg-[linear-gradient(90deg,#0ea99b,#6c5ce7,#e85d8a)] bg-clip-text text-transparent">
                    迷わずたどり着く。
                  </span>
                </>
              ) : (
                <span className="bg-[linear-gradient(90deg,#0ea99b,#6c5ce7,#e85d8a)] bg-clip-text text-transparent">
                  {t.homeTitle}
                </span>
              )}
            </h1>
            <p className="mt-2.5 max-w-[560px] text-[15px] text-[var(--dim)]">
              {t.homeSub}
            </p>
            <form
              className="mt-5 flex max-w-[640px] items-center gap-2.5 rounded-full bg-[var(--surface)] py-1.5 pl-[18px] pr-1.5 shadow-[var(--shadow)] ring-1 ring-[var(--border)]"
              onSubmit={(e) => {
                e.preventDefault();
                setTab("all");
                setScreen("list");
              }}
            >
              <Search size={19} className="shrink-0 text-[var(--dim)]" />
              <input
                type="search"
                aria-label={t.searchAll}
                placeholder={t.searchAll}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-[var(--dim)]"
              />
              <button
                type="submit"
                className="min-h-11 shrink-0 whitespace-nowrap rounded-full bg-[var(--text)] px-5 py-2.5 text-sm font-extrabold text-white"
              >
                {jp ? "検索" : "Search"}
              </button>
            </form>
            <div className="mt-3.5 grid max-w-[640px] grid-cols-1 gap-2.5 min-[420px]:grid-cols-2">
              <button
                type="button"
                onClick={() => setScreen("settings")}
                className="flex min-w-0 items-center gap-2.5 rounded-[var(--radius-s)] bg-[var(--surface)] px-3.5 py-2.5 text-left ring-1 ring-[var(--border)]"
              >
                <Library size={20} className="shrink-0 text-[var(--accent-strong)]" />
                <span className="min-w-0">
                  <span className="block text-[10px] font-extrabold tracking-[0.1em] text-[var(--dim)]">
                    {t.serverLabel}
                  </span>
                  <span className="block truncate text-[13px] font-bold">
                    {server === "jp" ? t.jpServer : t.globalServer}
                  </span>
                </span>
                <ChevronRight size={16} className="ml-auto shrink-0 text-[var(--dim)]" />
              </button>
              <button
                type="button"
                onClick={() => setScreen("settings")}
                className="flex min-w-0 items-center gap-2.5 rounded-[var(--radius-s)] bg-[var(--surface)] px-3.5 py-2.5 text-left ring-1 ring-[var(--border)]"
              >
                <BookOpen size={20} className="shrink-0 text-[var(--accent-strong)]" />
                <span className="min-w-0">
                  <span className="block text-[10px] font-extrabold tracking-[0.1em] text-[var(--dim)]">
                    {t.langLabel}
                  </span>
                  <span className="block truncate text-[13px] font-bold">
                    {lang === "jp" ? t.jpLang : t.enLang}
                  </span>
                </span>
                <ChevronRight size={16} className="ml-auto shrink-0 text-[var(--dim)]" />
              </button>
            </div>
          </div>

          <section className="pt-7">
            <div className="mb-3.5 flex items-center justify-between gap-3">
              <h2 className="text-xl font-black">{t.unitsBrowse}</h2>
            </div>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
              {unitCards.map((u) => (
                <button
                  key={u.code}
                  type="button"
                  onClick={() => {
                    setUnitFilter(u.code);
                    setTab("all");
                    setScreen("list");
                  }}
                  className="flex min-h-[104px] w-full flex-col justify-end gap-0.5 rounded-[var(--radius)] p-[18px] text-left text-white shadow-[var(--shadow)]"
                  style={{
                    background: `linear-gradient(135deg, ${u.soft}, ${u.color} 55%, ${u.color})`,
                  }}
                >
                  <span className="text-[15px] font-extrabold leading-[1.35]">
                    {jp ? u.jp : u.en}
                  </span>
                  <span className="text-xs opacity-85">
                    {u.en} · {unitCounts.get(u.code) ?? 0}{" "}
                    {jp ? "件" : "stories"}
                  </span>
                </button>
              ))}
            </div>
          </section>

          <section className="pt-7">
            <div className="mb-3.5 flex items-center justify-between gap-3">
              <h2 className="text-xl font-black">{t.newStories}</h2>
              <button
                type="button"
                onClick={() => {
                  setTab("all");
                  setScreen("list");
                }}
                className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap px-1 py-2 text-[13px] font-extrabold text-[var(--accent-strong)]"
              >
                {t.viewAll}
                <ChevronRight size={15} />
              </button>
            </div>
            {catalog.isPending ? (
              <p className="py-16 text-center text-[var(--dim)]">{t.loading}</p>
            ) : catalog.isError ? (
              <div className="py-16 text-center">
                <p className="text-[var(--dim)]">{t.loadError}</p>
                <button
                  type="button"
                  onClick={() => void catalog.refetch()}
                  className="mt-4 rounded-full bg-[var(--accent)] px-5 py-2 font-bold text-white"
                >
                  {t.retry}
                </button>
              </div>
            ) : newest.length === 0 ? (
              <p className="py-16 text-center text-[var(--dim)]">{t.emptyCatalog}</p>
            ) : (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {newest.map((st) => (
                  <StoryCard
                    key={`${st.kind}:${st.storyKey}`}
                    story={st}
                    region={lang}
                    isFav={favSet.has(st.storyKey)}
                    episodesLabel={t.episodes}
                    onOpen={() => openStory(st)}
                    onToggleFav={() => toggleFav(st)}
                    favLabel={jp ? "お気に入り" : "Favorite"}
                  />
                ))}
              </div>
            )}
          </section>

          {favSet.size > 0 && favPreview.length > 0 && (
            <section className="pt-7">
              <div className="mb-3.5 flex items-center justify-between gap-3">
                <h2 className="text-xl font-black">
                  {t.favs} ({favSet.size})
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    setTab("fav");
                    setScreen("list");
                  }}
                  className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap px-1 py-2 text-[13px] font-extrabold text-[var(--accent-strong)]"
                >
                  {t.viewAll}
                  <ChevronRight size={15} />
                </button>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {favPreview.map((st) => (
                  <StoryCard
                    key={`${st.kind}:${st.storyKey}`}
                    story={st}
                    region={lang}
                    isFav
                    episodesLabel={t.episodes}
                    onOpen={() => openStory(st)}
                    onToggleFav={() => toggleFav(st)}
                    favLabel={jp ? "お気に入り" : "Favorite"}
                  />
                ))}
              </div>
            </section>
          )}

          <footer className="pt-9 text-center text-xs text-[var(--dim)]">
            {jp
              ? "ストーリー本文・音声・画像は、公開ソースからアクセスのたびにライブ取得します。"
              : "Story text, audio and images are fetched live from public sources on every visit."}
          </footer>
        </main>
        <BottomNav screen={screen} tab={tab} onNav={goNav} t={t} />
      </div>
    );
  }

  // -------------------------------------------------------------- settings
  if (screen === "settings") {
    const serverOptions = [
      {
        key: "jp" as Region,
        badge: "JP",
        title: t.jpServer,
        desc: jp
          ? "日本のサーバーで配信されているストーリーを表示します。"
          : "Shows stories published on the Japanese server.",
      },
      {
        key: "en" as Region,
        badge: "EN",
        title: t.globalServer,
        desc: jp
          ? "グローバル版サーバーで配信されているストーリーを表示します。"
          : "Shows stories published on the global server.",
      },
    ];
    const langOptions = [
      {
        key: "jp" as Region,
        badge: "あ",
        title: t.jpLang,
        desc: jp
          ? "ボタンや見出しなどの表示を日本語にします。"
          : "Show buttons and headings in Japanese.",
      },
      {
        key: "en" as Region,
        badge: "A",
        title: t.enLang,
        desc: jp
          ? "ボタンや見出しなどの表示を英語にします。"
          : "Show buttons and headings in English.",
      },
    ];
    const optionBtn = (
      selected: boolean,
      onClick: () => void,
      badge: string,
      title: string,
      desc: string,
      label: string,
    ) => (
      <button
        key={title}
        type="button"
        role="radio"
        aria-checked={selected}
        aria-label={label}
        onClick={onClick}
        className={`flex min-h-[92px] w-full items-center gap-3.5 rounded-[var(--radius)] border-2 p-[18px] text-left transition ${
          selected
            ? "border-[var(--accent)] bg-[#e0f5f2]"
            : "border-[var(--border)] bg-[var(--surface)]"
        }`}
      >
        <span className="flex h-[46px] w-[46px] shrink-0 items-center justify-center rounded-[14px] bg-[var(--surface-2)] font-display text-sm font-extrabold ring-1 ring-[var(--border)]">
          {badge}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-bold leading-snug">{title}</span>
          <span className="mt-0.5 block text-xs leading-relaxed text-[var(--dim)]">
            {desc}
          </span>
        </span>
        <span
          className={`flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-full border-2 ${
            selected
              ? "border-[var(--accent)] bg-[var(--accent)] text-white"
              : "border-[var(--border)] text-transparent"
          }`}
        >
          <Check size={14} strokeWidth={3} />
        </span>
      </button>
    );
    return (
      <div className="min-h-screen bg-[var(--bg)]">
        <TopBar screen={screen} tab={tab} onNav={goNav} jp={jp} t={t} />
        <main className="mx-auto w-full max-w-3xl px-4 pb-28 pt-2 md:pb-16">
          <div className="pt-8">
            <h1 className="text-3xl font-black">{t.settings}</h1>
            <p className="mt-2 max-w-[560px] text-[15px] text-[var(--dim)]">
              {t.settingsDesc}
            </p>
          </div>

          <div className="mt-6 grid grid-cols-1 overflow-hidden rounded-[var(--radius)] bg-[var(--surface)] shadow-[var(--shadow)] ring-1 ring-[var(--border)] sm:grid-cols-2">
            <div className="flex items-center gap-3.5 p-5">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#e0f5f2] text-[var(--accent-strong)]">
                <Library size={21} />
              </span>
              <span className="min-w-0">
                <span className="block text-[11px] font-extrabold tracking-[0.1em] text-[var(--dim)]">
                  {t.currentServer}
                </span>
                <span className="block truncate text-base font-bold">
                  {server === "jp" ? t.jpServer : t.globalServer}
                </span>
              </span>
            </div>
            <div className="flex items-center gap-3.5 border-t border-[var(--border)] p-5 sm:border-l sm:border-t-0">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#e0f5f2] text-[var(--accent-strong)]">
                <BookOpen size={21} />
              </span>
              <span className="min-w-0">
                <span className="block text-[11px] font-extrabold tracking-[0.1em] text-[var(--dim)]">
                  {t.currentLang}
                </span>
                <span className="block truncate text-base font-bold">
                  {lang === "jp" ? t.jpLang : t.enLang}
                </span>
              </span>
            </div>
          </div>

          <section className="pt-7">
            <div className="mb-3.5 flex items-center justify-between gap-3">
              <h2 className="text-[17px] font-black">{t.serverLabel}</h2>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2" role="radiogroup" aria-label={t.serverLabel}>
              {serverOptions.map((o) =>
                optionBtn(
                  server === o.key,
                  () => setServer(o.key),
                  o.badge,
                  o.title,
                  o.desc,
                  o.title,
                ),
              )}
            </div>
          </section>

          <section className="pt-7">
            <div className="mb-3.5 flex items-center justify-between gap-3">
              <h2 className="text-[17px] font-black">{t.langLabel}</h2>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2" role="radiogroup" aria-label={t.langLabel}>
              {langOptions.map((o) =>
                optionBtn(
                  lang === o.key,
                  () => setLang(o.key),
                  o.badge,
                  o.title,
                  o.desc,
                  o.title,
                ),
              )}
            </div>
          </section>

          <p className="mt-6 text-center text-xs leading-relaxed text-[var(--dim)]">
            {t.serverNote}
            <br />
            {t.langNote}
          </p>
        </main>
        <BottomNav screen={screen} tab={tab} onNav={goNav} t={t} />
      </div>
    );
  }

  // -------------------------------------------------------------- library
  const listTitle =
    tab === "fav" ? t.favs : tab === "event" ? t.events : tab === "unit" ? t.units : t.library;
  const unitChipDefs: { code: string; label: string; color: string }[] = [
    { code: "all", label: t.allUnits, color: "#7a8199" },
    ...Object.entries(UNITS).map(([code, m]) => ({
      code,
      label: jp ? m.jp : m.en,
      color: m.color,
    })),
    { code: "mixed", label: t.mixed, color: "#64798a" },
  ];
  return (
    <div className="min-h-screen bg-[var(--bg)]">
      <TopBar screen={screen} tab={tab} onNav={goNav} jp={jp} t={t} />
      <main className="mx-auto w-full max-w-6xl px-4 pb-28 pt-6 md:pb-16 sm:px-8">
        <div className="flex items-end justify-between gap-3">
          <h1 className="text-3xl font-black">{listTitle}</h1>
          <p className="shrink-0 text-[13px] font-bold text-[var(--dim)]">
            {jp ? `${listForTab.length} 件` : `${listForTab.length} stories`}
          </p>
        </div>

        <div className="mt-5 flex flex-col gap-2.5 sm:flex-row sm:items-center">
          <label className="relative flex min-w-0 flex-1 items-center gap-2.5 rounded-full bg-[var(--surface)] py-1.5 pl-[18px] pr-4 shadow-[var(--shadow)] ring-1 ring-[var(--border)]">
            <Search size={19} className="pointer-events-none shrink-0 text-[var(--dim)]" />
            <input
              type="search"
              aria-label={t.searchPh}
              placeholder={t.searchPh}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="min-w-0 flex-1 bg-transparent py-2 text-[15px] outline-none placeholder:text-[var(--dim)]"
            />
          </label>
          <div className="flex shrink-0 items-center gap-2">
            <div
              className="flex rounded-full bg-[var(--surface)] p-[3px] ring-1 ring-[var(--border)]"
              role="group"
              aria-label={jp ? "種類" : "Type"}
            >
              {(
                [
                  { key: "all", label: t.allTypes },
                  { key: "event", label: t.events },
                  { key: "unit", label: t.units },
                ] as const
              ).map(({ key, label }) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={tab === key}
                  onClick={() => setTab(key)}
                  className={`min-h-[38px] whitespace-nowrap rounded-full px-3.5 py-1.5 text-[13px] font-bold transition sm:px-4 ${
                    tab === key
                      ? "bg-[var(--violet-soft)] text-[var(--violet)]"
                      : "text-[var(--dim)]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <button
              type="button"
              aria-label={jp ? "並び順を切り替え" : "Toggle sort order"}
              onClick={() => setSort(sort === "asc" ? "desc" : "asc")}
              className="inline-flex min-h-12 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-[var(--surface)] px-4 py-2.5 text-sm font-bold shadow-[var(--shadow)] ring-1 ring-[var(--border)]"
            >
              {sort === "asc" ? (
                <ArrowUpNarrowWide size={16} className="text-[var(--accent-strong)]" />
              ) : (
                <ArrowDownNarrowWide size={16} className="text-[var(--accent-strong)]" />
              )}
              {sort === "asc" ? t.oldest : t.newest}
            </button>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label={t.allUnits}>
          {unitChipDefs.map((c) => (
            <button
              key={c.code}
              type="button"
              aria-pressed={unitFilter === c.code}
              onClick={() => setUnitFilter(c.code)}
              className={`inline-flex min-h-10 items-center gap-[7px] whitespace-nowrap rounded-full px-[15px] py-2 text-[13px] font-bold ring-1 transition ${
                unitFilter === c.code
                  ? "bg-[var(--text)] text-white ring-[var(--text)]"
                  : "bg-[var(--surface)] text-[var(--text)] ring-[var(--border)]"
              }`}
            >
              <span
                className="h-[9px] w-[9px] shrink-0 rounded-full"
                style={{ background: unitFilter === c.code ? "#fff" : c.color }}
              />
              {c.label}
            </button>
          ))}
        </div>

        {catalog.isPending ? (
          <p className="py-16 text-center text-[var(--dim)]">{t.loading}</p>
        ) : catalog.isError ? (
          <div className="py-16 text-center">
            <p className="text-[var(--dim)]">{t.loadError}</p>
            <button
              type="button"
              onClick={() => void catalog.refetch()}
              className="mt-4 rounded-full bg-[var(--accent)] px-5 py-2 font-bold text-white"
            >
              {t.retry}
            </button>
          </div>
        ) : stories.length === 0 ? (
          <div className="py-16 text-center">
            <p className="mx-auto max-w-md text-[var(--dim)]">{t.emptyCatalog}</p>
            <button
              type="button"
              onClick={() => void catalog.refetch()}
              className="mt-4 rounded-full bg-[var(--accent)] px-5 py-2 font-bold text-white"
            >
              {t.retry}
            </button>
          </div>
        ) : listForTab.length === 0 ? (
          <p className="py-16 text-center text-[var(--dim)]">
            {tab === "fav" && favSet.size === 0 ? t.noFav : t.noResults}
          </p>
        ) : (
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {listForTab.map((st) => (
              <StoryCard
                key={`${st.kind}:${st.storyKey}`}
                story={st}
                region={lang}
                isFav={favSet.has(st.storyKey)}
                episodesLabel={t.episodes}
                onOpen={() => openStory(st)}
                onToggleFav={() => toggleFav(st)}
                favLabel={jp ? "お気に入り" : "Favorite"}
              />
            ))}
          </div>
        )}
      </main>
      <BottomNav screen={screen} tab={tab} onNav={goNav} t={t} />
    </div>
  );

}

// Remote asset URLs (sekai.best CDN, GitHub raw) do not load directly inside
// the artifact's sandboxed webview, so every image is resolved through the
// getImage action, which serves the bytes back from same-origin blob
// storage. Returns null while loading or when the source has no image.
// A list page mounts hundreds of cards at once, so resolutions go through a
// small client-side queue: too many simultaneous action calls overload the
// endpoint and come back as transient 503s, which the retry then absorbs.
const IMAGE_QUEUE_MAX = 6;
let imageInFlight = 0;
const imageWaiters: Array<() => void> = [];

function acquireImageSlot(): Promise<void> {
  if (imageInFlight < IMAGE_QUEUE_MAX) {
    imageInFlight += 1;
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    imageWaiters.push(() => {
      imageInFlight += 1;
      resolve();
    });
  });
}

function releaseImageSlot() {
  imageInFlight -= 1;
  const next = imageWaiters.shift();
  if (next) next();
}

async function fetchProxiedImage(url: string) {
  await acquireImageSlot();
  try {
    return await api.getImage({ url });
  } finally {
    releaseImageSlot();
  }
}

function useProxiedImage(src: string | null): string | null {
  const q = useQuery({
    queryKey: ["image", src],
    queryFn: () => fetchProxiedImage(src as string),
    enabled: !!src,
    staleTime: Infinity,
    gcTime: Infinity,
    retry: 2,
  });
  return q.data?.url ?? null;
}

function Thumb({
  src,
  alt,
  className,
  tint,
}: {
  src: string | null;
  alt: string;
  className?: string;
  tint: string;
}) {
  const resolved = useProxiedImage(src);
  const [failedFor, setFailedFor] = useState<string | null>(null);
  if (!resolved || failedFor === resolved) {
    return (
      <div
        aria-hidden
        className={`flex items-center justify-center ${className ?? ""}`}
        style={{ background: tint }}
      >
        <ImageOff size={22} style={{ color: "var(--dim)" }} />
      </div>
    );
  }
  return (
    <img
      src={resolved}
      alt={alt}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setFailedFor(resolved)}
      className={className}
    />
  );
}

function EpisodeThumb({
  episode,
  color,
}: {
  episode: Episode;
  color: string;
}) {
  const resolved = useProxiedImage(episode.imageUrl);
  const [failedFor, setFailedFor] = useState<string | null>(null);
  if (resolved && failedFor !== resolved) {
    return (
      <img
        src={resolved}
        alt=""
        loading="lazy"
      referrerPolicy="no-referrer"
        onError={() => setFailedFor(resolved)}
        className="h-11 w-16 shrink-0 rounded-lg object-cover"
      />
    );
  }
  return (
    <span
      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full font-display text-sm font-extrabold text-white"
      style={{ background: color }}
    >
      {episode.episodeNo}
    </span>
  );
}

function CharaIcon({
  characterId,
  name,
  color,
}: {
  characterId: number | null;
  name: string;
  color: string;
}) {
  const resolved = useProxiedImage(
    characterId != null ? charaIconUrl(characterId) : null,
  );
  const [failedFor, setFailedFor] = useState<string | null>(null);
  if (!resolved || failedFor === resolved) {
    return (
      <span
        aria-hidden
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full font-display text-base font-extrabold text-white"
        style={{ background: color }}
      >
        {name.slice(0, 1)}
      </span>
    );
  }
  return (
    <span
      aria-hidden
      className="block h-10 w-10 shrink-0 overflow-hidden rounded-full"
      style={{
        background: `${color}2e`,
        boxShadow: `inset 0 0 0 2px ${color}`,
      }}
    >
      <img
        src={resolved}
        alt=""
        loading="lazy"
      referrerPolicy="no-referrer"
        onError={() => setFailedFor(resolved)}
        className="h-full w-full object-cover"
      />
    </span>
  );
}

function FavButton({
  active,
  label,
  onClick,
}: {
  active: boolean;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={active}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white shadow-sm ring-1 ring-[var(--border)] transition hover:scale-105"
    >
      <Heart
        size={20}
        style={{ color: active ? "var(--pink)" : "#b8c9d4" }}
        fill={active ? "var(--pink)" : "none"}
      />
    </button>
  );
}

function StoryCard({
  story,
  region,
  isFav,
  episodesLabel,
  onOpen,
  onToggleFav,
  favLabel,
}: {
  story: Story;
  region: Region;
  isFav: boolean;
  episodesLabel: string;
  onOpen: () => void;
  onToggleFav: () => void;
  favLabel: string;
}) {
  const meta = unitMeta(story.unit);
  const thumbSrc = story.bannerUrl ?? story.episodes[0]?.imageUrl ?? null;
  return (
    <article
      className="relative flex h-full cursor-pointer flex-col overflow-hidden rounded-[var(--radius)] bg-[var(--surface)] shadow-[var(--shadow)] ring-1 ring-[var(--border)] transition hover:shadow-md"
      onClick={onOpen}
    >
      <Thumb
        src={thumbSrc}
        alt={story.title}
        className="h-36 w-full object-cover"
        tint={meta ? meta.soft : "var(--surface-soft)"}
      />
      <div
        className="flex flex-1 flex-col p-4 pl-5"
        style={{
          boxShadow: `inset 5px 0 0 0 ${meta ? meta.color : "var(--accent)"}`,
        }}
      >
        <div className="flex items-start justify-between gap-2">
          <h3 className="font-display text-[17px] font-bold leading-snug">
            {story.title}
          </h3>
          <FavButton active={isFav} label={favLabel} onClick={onToggleFav} />
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-[var(--dim)]">
          <UnitChips story={story} region={region} />
          {story.kind === "event" && story.startAt != null && (
            <span>{fmtDate(story.startAt, region)}</span>
          )}
          <span>
            {story.episodes.length} {episodesLabel}
          </span>
        </div>
        {story.outline && (
          <p className="mt-2 line-clamp-2 text-sm leading-relaxed text-[var(--dim)]">
            {story.outline.replace(/\n/g, " ")}
          </p>
        )}
      </div>
    </article>
  );
}

type ReaderT = {
  back: string;
  prevEp: string;
  nextEp: string;
  readError: string;
  retry: string;
  loading: string;
  autoPlay: string;
  pause: string;
  resume: string;
  stop: string;
  prevLine: string;
  nextLine: string;
  replay: string;
  fromStart: string;
  finishedMsg: string;
  playingVoice: string;
  playingSe: string;
  preparing: string;
  loadAudio: string;
  loadDone: string;
  loadCancel: string;
  loadFailedNote: string;
  nowLoading: string;
  filesUnit: string;
  lineWord: string;
  seWord: string;
  playLine: string;
  stopLine: string;
  audioLabel: string;
  autoHint: string;
  watchAll: string;
  playAll: string;
  epList: string;
  playFromEp: string;
  playFromLine: string;
  loadingNextEp: string;
  allFinishedMsg: string;
  continuousHint: string;
};

type AutoStatus = "idle" | "loading" | "playing" | "paused" | "finished";

const sleepMs = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

// Builds a short silent WAV as an object URL. A looping media element
// playing this silence is kept running while Web Audio plays the story:
// on iOS it holds the audio session in the "playback" category (the same
// channel a plain <audio> element uses), so decoded Web Audio output is
// not muted by the silent switch.
function makeSilenceUrl(): string {
  const sampleRate = 44100;
  const frames = Math.floor(sampleRate / 2);
  const buf = new ArrayBuffer(44 + frames * 2);
  const v = new DataView(buf);
  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(offset + i, s.charCodeAt(i));
  };
  writeStr(0, "RIFF");
  v.setUint32(4, 36 + frames * 2, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  writeStr(36, "data");
  v.setUint32(40, frames * 2, true);
  return URL.createObjectURL(new Blob([buf], { type: "audio/wav" }));
}



// ------------------------------------------------------- merged track utils
// Auto-play merges an episode's voices and sound effects into ONE
// continuous track (see the Reader audio engine). The merged format is
// PCM WAV, deliberately not MP3: byte-concatenating MP3 files proved
// unreliable in a real browser — an MP3 frame's audio often starts in
// a "bit reservoir" built up from the preceding frames of its own
// file, so a spliced stream is not self-contained, and Chrome's
// decoder stopped with MEDIA_ERR_DECODE exactly at the first segment
// boundary (t≈4.9s of a 5.04s first file) even though tolerant
// decoders (ffmpeg) accepted the same bytes. WAV frames are
// independent samples, so a merged WAV plays cleanly across every
// boundary and every position is sample-accurate.

function encodeWavMono(buffer: AudioBuffer): Blob {
  const data = buffer.getChannelData(0);
  const sampleRate = buffer.sampleRate;
  const out = new DataView(new ArrayBuffer(44 + data.length * 2));
  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) out.setUint8(offset + i, s.charCodeAt(i));
  };
  writeStr(0, "RIFF");
  out.setUint32(4, 36 + data.length * 2, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  out.setUint32(16, 16, true);
  out.setUint16(20, 1, true); // PCM
  out.setUint16(22, 1, true); // mono
  out.setUint32(24, sampleRate, true);
  out.setUint32(28, sampleRate * 2, true);
  out.setUint16(32, 2, true);
  out.setUint16(34, 16, true);
  writeStr(36, "data");
  out.setUint32(40, data.length * 2, true);
  for (let i = 0; i < data.length; i++) {
    const s = Math.max(-1, Math.min(1, data[i] ?? 0));
    out.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Blob([out.buffer], { type: "audio/wav" });
}

function Reader({
  story,
  episode,
  episodeIdx,
  region,
  lang,
  isFav,
  onToggleFav,
  onBack,
  onPrev,
  onNext,
  t,
}: {
  story: Story;
  episode: Episode;
  episodeIdx: number;
  region: Region;
  lang: Region;
  isFav: boolean;
  onToggleFav: () => void;
  onBack: () => void;
  onPrev: (() => void) | null;
  onNext: (() => void) | null;
  t: ReaderT;
}) {
  const scenario = useQuery({
    queryKey: ["scenario", region, story.kind, story.assetbundleName, episode.scenarioId],
    queryFn: () =>
      api.getScenario({
        region,
        kind: story.kind,
        bundle: story.assetbundleName,
        scenarioId: episode.scenarioId,
      }),
  });

  const lines = useMemo(() => scenario.data?.lines ?? [], [scenario.data]);
  const timeline = useMemo(
    () => scenario.data?.timeline ?? [],
    [scenario.data],
  );

  // ------------------------------------------------------------ audio engine
  // Playback runs on ONE plain media element playing ONE merged track
  // (built by buildMerged below), NOT on Web Audio sequencing and NOT
  // on MP3 byte concatenation. Field reports drove this design:
  //  1. Sequencing decoded buffers from JavaScript (Web Audio) needs
  //     JS to advance every line, and browsers suspend JS and
  //     AudioContext rendering when the app goes to the background or
  //     the screen locks — playback cut out at the end of the current
  //     line. A media element playing a single file is rendered by the
  //     OS media pipeline instead, so it keeps playing in the
  //     background like any music app.
  //  2. Byte-concatenating the source MP3s into one file also failed:
  //     an MP3 frame's audio often starts in a bit reservoir built
  //     from its own file's preceding frames, so spliced streams are
  //     not self-contained — Chrome's decoder stopped with
  //     MEDIA_ERR_DECODE at the first segment boundary. The merged
  //     track is therefore rendered to PCM WAV (22.05kHz mono): every
  //     position is an independent sample, boundaries cannot break,
  //     and segment positions are sample-accurate.
  //  3. The merged track keeps scenario order: each voice/SE sits at a
  //     segment placed by its decoded duration, with the snippet
  //     delays, inter-line pauses and voiceless steps rendered in as
  //     silence, and each item's volume baked in — so the current
  //     line, prev/next and per-line playback are all recovered from
  //     the element's currentTime through the segment table.
  //  4. The element is unlocked inside the user's tap (it first loops
  //     a silent clip), so swapping its src to the merged track after
  //     the preload needs no fresh gesture. Media Session metadata and
  //     handlers are registered so OS-level controls (lock screen,
  //     headphones) drive the same play/pause/prev/next.
  // Position UI (highlight, progress) updates from timeupdate plus a
  // light poll while playing; those updates pause in the background
  // together with the page, but the audio does not, and the UI
  // re-syncs on the next timeupdate / visibility change.
  const elRef = useRef<HTMLAudioElement | null>(null);
  const actxRef = useRef<AudioContext | null>(null);
  const silenceUrlRef = useRef<string | null>(null);
  const loadedUrlRef = useRef<string | null>(null);
  const singleBlobUrlRef = useRef<string | null>(null);
  const mergedRef = useRef<{
    key: string;
    url: string;
    segments: { start: number; dur: number }[];
  } | null>(null);
  const seqRef = useRef(0);
  const modeRef = useRef<"auto" | "single" | null>(null);
  const singleEndRef = useRef<number | null>(null);
  const lineRefs = useRef<Array<HTMLElement | null>>([]);
  const statusRef = useRef<AutoStatus>("idle");
  const currentTlRef = useRef<number | null>(null);
  // Decoded (and downmixed) buffers by source URL, so repeated
  // candidates and replays never decode the same file twice.
  const urlBufferCacheRef = useRef<Map<string, AudioBuffer | null>>(new Map());

  const [status, setStatusState] = useState<AutoStatus>("idle");
  const [currentTl, setCurrentTlState] = useState<number | null>(null);
  const [currentLine, setCurrentLine] = useState<number | null>(null);
  const [currentKind, setCurrentKind] = useState<"talk" | "se" | null>(null);
  const [busy, setBusy] = useState(false);
  const [singleLine, setSingleLine] = useState<number | null>(null);
  const [singleLoading, setSingleLoading] = useState<number | null>(null);
  // Preload state for auto-play: before playback starts, every voice/SE
  // file in the episode timeline is resolved through getAudio, fetched,
  // decoded, mixed into a single track and kept in memory (keyed by
  // episode), so playback itself never fetches again. loadState drives
  // the progress UI in the control bar.
  const [loadState, setLoadState] = useState<{
    phase: "loading" | "done";
    loaded: number;
    total: number;
    failed: number;
    current: string;
  } | null>(null);
  const episodeKey = `${region}:${story.assetbundleName}:${episode.scenarioId}`;
  const episodeKeyRef = useRef(episodeKey);
  episodeKeyRef.current = episodeKey;
  const timelineRef = useRef(timeline);
  timelineRef.current = timeline;

  const setMediaSessionState = (s: AutoStatus) => {
    try {
      const ms = (
        navigator as unknown as {
          mediaSession?: { playbackState: string };
        }
      ).mediaSession;
      if (ms) {
        ms.playbackState =
          s === "playing" ? "playing" : s === "paused" ? "paused" : "none";
      }
    } catch {
      /* ignore */
    }
  };

  const setStatus = (s: AutoStatus) => {
    statusRef.current = s;
    setStatusState(s);
    setMediaSessionState(s);
  };

  const setCurrentTl = (i: number | null) => {
    currentTlRef.current = i;
    setCurrentTlState(i);
  };

  const finishSingle = () => {
    modeRef.current = null;
    singleEndRef.current = null;
    setSingleLine(null);
  };

  // Derives the current timeline step (highlight, progress) from the
  // element's playback position in the merged track.
  const syncFromElement = () => {
    const el = elRef.current;
    const m = mergedRef.current;
    if (!el || !m || m.key !== episodeKeyRef.current) return;
    if (modeRef.current !== "auto" && modeRef.current !== "single") return;
    const pos = el.currentTime;
    if (
      modeRef.current === "single" &&
      singleEndRef.current != null &&
      pos >= singleEndRef.current
    ) {
      try {
        el.pause();
      } catch {
        /* ignore */
      }
      finishSingle();
      return;
    }
    let idx = m.segments.length - 1;
    for (let i = 0; i < m.segments.length; i++) {
      const s = m.segments[i];
      if (s && pos < s.start + s.dur) {
        idx = i;
        break;
      }
    }
    if (idx < 0) return;
    const item = timelineRef.current[idx];
    if (currentTlRef.current !== idx) setCurrentTl(idx);
    setCurrentKind(item ? item.kind : null);
    if (item && item.kind === "talk" && item.lineIndex != null) {
      setCurrentLine(item.lineIndex);
    }
  };

  const handleEnded = () => {
    if (modeRef.current === "auto") {
      modeRef.current = null;
      setCurrentKind(null);
      setBusy(false);
      // End of the episode: auto-play stops here (it does not advance
      // to the next episode on its own).
      setStatus("finished");
    } else if (modeRef.current === "single") {
      finishSingle();
    }
  };

  const getEl = (): HTMLAudioElement | null => {
    if (elRef.current) return elRef.current;
    try {
      const el = new Audio();
      el.preload = "auto";
      el.setAttribute("referrerpolicy", "no-referrer");
      el.addEventListener("timeupdate", () => syncFromElement());
      el.addEventListener("ended", () => handleEnded());
      elRef.current = el;
      return el;
    } catch {
      return null;
    }
  };

  // The decode context is used ONLY to decode and mix during the
  // preload (offline work); audible playback is the media element's.
  const ensureCtx = (): AudioContext | null => {
    if (actxRef.current) return actxRef.current;
    try {
      const AC =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AC) return null;
      actxRef.current = new AC();
      return actxRef.current;
    } catch {
      return null;
    }
  };

  // Registers OS-level playback metadata and controls (lock screen,
  // notification, headphones) for the merged playback.
  const setupMediaSession = () => {
    try {
      const nav = navigator as unknown as {
        mediaSession?: {
          metadata: unknown;
          setActionHandler: (
            action: string,
            handler: (() => void) | null,
          ) => void;
        };
      };
      const ms = nav.mediaSession;
      if (!ms) return;
      const MM = (
        window as unknown as {
          MediaMetadata?: new (init: {
            title?: string;
            artist?: string;
          }) => unknown;
        }
      ).MediaMetadata;
      if (MM) {
        ms.metadata = new MM({ title: episode.title, artist: story.title });
      }
      ms.setActionHandler("play", () => resumeAuto());
      ms.setActionHandler("pause", () => pauseAuto());
      ms.setActionHandler("previoustrack", () => {
        const c = currentTlRef.current;
        if (c != null && c > 0) startAuto(c - 1);
      });
      ms.setActionHandler("nexttrack", () => {
        const c = currentTlRef.current;
        if (c != null) startAuto(c + 1);
      });
      ms.setActionHandler("stop", () => stopAuto());
    } catch {
      /* ignore */
    }
  };

  const labelForItem = (item: (typeof timeline)[number]): string => {
    if (item.kind === "talk" && item.lineIndex != null) {
      const speaker = lines[item.lineIndex]?.speaker;
      return speaker
        ? `${t.lineWord} ${item.lineIndex + 1}（${speaker}）`
        : `${t.lineWord} ${item.lineIndex + 1}`;
    }
    return item.seId ? `${t.seWord} ${item.seId}` : t.seWord;
  };

  const decodeBuffer = (
    ctx: AudioContext,
    data: ArrayBuffer,
  ): Promise<AudioBuffer | null> =>
    new Promise((resolve) => {
      let settled = false;
      const ok = (b: AudioBuffer) => {
        if (!settled) {
          settled = true;
          resolve(b);
        }
      };
      const ng = () => {
        if (!settled) {
          settled = true;
          resolve(null);
        }
      };
      try {
        // Promise form (modern) and callback form (older Safari) are
        // both wired; the settled guard keeps the first result.
        const p = ctx.decodeAudioData(data, ok, ng);
        if (p && typeof p.then === "function") p.then(ok, ng);
      } catch {
        ng();
      }
    });

  const TRACK_RATE = 22050;

  // Resamples a decoded buffer to the track's mono 22.05kHz layout, so
  // the mix (and the WAV kept in memory) stays small regardless of the
  // source files' rates and channel counts.
  const downmixBuffer = async (
    buf: AudioBuffer,
  ): Promise<AudioBuffer | null> => {
    try {
      const len = Math.max(1, Math.ceil(buf.duration * TRACK_RATE));
      const off = new OfflineAudioContext(1, len, TRACK_RATE);
      const src = off.createBufferSource();
      src.buffer = buf;
      src.connect(off.destination);
      src.start();
      return await off.startRendering();
    } catch {
      return null;
    }
  };

  // Resolves one source URL (via the getAudio proxy) to a decoded,
  // downmixed AudioBuffer; null when the file does not exist or cannot
  // be decoded.
  const fetchDecode = async (sourceUrl: string): Promise<AudioBuffer | null> => {
    const ctx = ensureCtx();
    if (!ctx) return null;
    try {
      const r = await api.getAudio({ url: sourceUrl });
      if (!r.url) return null;
      const res = await fetch(r.url, { referrerPolicy: "no-referrer" });
      if (!res.ok) return null;
      const data = await res.arrayBuffer();
      if (data.byteLength === 0) return null;
      const decoded = await decodeBuffer(ctx, data);
      if (!decoded) return null;
      return (await downmixBuffer(decoded)) ?? decoded;
    } catch {
      return null;
    }
  };

  // Tries the candidates in order and returns the first that decodes.
  const resolveToBuffer = async (
    candidates: string[],
  ): Promise<AudioBuffer | null> => {
    for (const c of candidates) {
      if (urlBufferCacheRef.current.has(c)) {
        const cached = urlBufferCacheRef.current.get(c) ?? null;
        if (cached) return cached;
        continue;
      }
      const buf = await fetchDecode(c);
      urlBufferCacheRef.current.set(c, buf);
      if (buf) return buf;
    }
    return null;
  };

  // Loads every audio file the timeline needs, mixes them into a
  // single WAV track (scenario order; delays and pauses as silence;
  // per-item volume baked in) and keeps a segment table of each item's
  // start/duration in the track. A file whose candidates all fail
  // counts as failed and becomes a short silence segment — it never
  // blocks the rest. Returns false when the build was superseded, or
  // when the episode has no playable audio at all.
  const buildMerged = async (seq: number): Promise<boolean> => {
    const key = episodeKey;
    if (mergedRef.current?.key === key) return true;
    const hasAudio = timeline.map(
      (item) =>
        (item.kind === "talk" ? item.voiceUrls : item.seUrls).length > 0,
    );
    const total = hasAudio.filter(Boolean).length;
    let loaded = 0;
    let failed = 0;
    setLoadState({ phase: "loading", loaded: 0, total, failed: 0, current: "" });
    const buffers: (AudioBuffer | null)[] = timeline.map(() => null);
    let cursor = 0;
    const worker = async () => {
      while (cursor < timeline.length) {
        if (seqRef.current !== seq) return;
        const ti = cursor;
        cursor += 1;
        const item = timeline[ti];
        if (!item || !hasAudio[ti]) continue;
        setLoadState((prev) =>
          prev && prev.phase === "loading"
            ? { ...prev, current: labelForItem(item) }
            : prev,
        );
        buffers[ti] = await resolveToBuffer(
          item.kind === "talk" ? item.voiceUrls : item.seUrls,
        );
        if (seqRef.current !== seq) return;
        loaded += 1;
        if (!buffers[ti]) failed += 1;
        const doneCount = loaded;
        const failCount = failed;
        setLoadState((prev) =>
          prev && prev.phase === "loading"
            ? { ...prev, loaded: doneCount, failed: failCount }
            : prev,
        );
      }
    };
    // A small pool keeps the proxy endpoint from being flooded while
    // still loading much faster than one file at a time.
    await Promise.all([worker(), worker(), worker(), worker()]);
    if (seqRef.current !== seq) return false;
    if (!buffers.some((b) => b)) {
      setLoadState({ phase: "done", loaded, total, failed, current: "" });
      return false;
    }
    // Lay out the segments (delays and pauses become silence in the
    // mix simply by where each buffer is placed).
    const segments: { start: number; dur: number }[] = [];
    let tcur = 0;
    timeline.forEach((item, i) => {
      const buf = buffers[i] ?? null;
      tcur += Math.min(Math.max(item.delay, 0), 1.5);
      const start = tcur;
      const dur = buf ? buf.duration : hasAudio[i] ? 0.45 : 0.65;
      segments.push({ start, dur });
      tcur += dur;
      if (i < timeline.length - 1) tcur += 0.18;
    });
    let url: string;
    try {
      const mix = new OfflineAudioContext(
        1,
        Math.max(1, Math.ceil(tcur * TRACK_RATE)),
        TRACK_RATE,
      );
      timeline.forEach((item, i) => {
        const buf = buffers[i] ?? null;
        const seg = segments[i];
        if (!buf || !seg) return;
        const src = mix.createBufferSource();
        src.buffer = buf;
        const gain = mix.createGain();
        gain.gain.value = Math.min(1, Math.max(0, item.volume));
        src.connect(gain);
        gain.connect(mix.destination);
        src.start(seg.start);
      });
      const rendered = await mix.startRendering();
      if (seqRef.current !== seq) return false;
      url = URL.createObjectURL(encodeWavMono(rendered));
    } catch {
      return false;
    }
    if (mergedRef.current) URL.revokeObjectURL(mergedRef.current.url);
    mergedRef.current = { key, url, segments };
    setLoadState({ phase: "done", loaded, total, failed, current: "" });
    return true;
  };

  // Points the element at `url`, seeks to `pos` and plays. Two hazards
  // are handled here:
  //  - Setting currentTime on an element whose just-swapped src has not
  //    loaded yet throws in some webviews, so the seek waits for the
  //    new resource.
  //  - Calling play() in the same moment as a src swap can be swallowed
  //    by the swap (the returned promise neither settles nor starts
  //    playback, leaving the element paused at 0 while the UI believes
  //    it is playing). So after a swap, play is deferred until canplay,
  //    and a one-shot watchdog retries play() if the element is still
  //    paused shortly after it should be playing.
  const playAt = (
    el: HTMLAudioElement,
    url: string,
    pos: number,
    opts: { shouldPlay: () => boolean; onBlocked: () => void },
  ) => {
    const { shouldPlay, onBlocked } = opts;
    try {
      el.loop = false;
      const sameSrc = loadedUrlRef.current === url;
      const seek = () => {
        try {
          el.currentTime = pos;
        } catch {
          /* ignore */
        }
      };
      const start = () => {
        if (!shouldPlay()) return;
        seek();
        try {
          const p = el.play();
          if (p) p.catch(onBlocked);
        } catch {
          onBlocked();
        }
        window.setTimeout(() => {
          if (
            shouldPlay() &&
            el.paused &&
            !el.ended &&
            loadedUrlRef.current === url
          ) {
            try {
              const p2 = el.play();
              if (p2) p2.catch(onBlocked);
            } catch {
              /* ignore */
            }
          }
        }, 1500);
      };
      if (sameSrc && el.readyState >= 1) {
        start();
      } else {
        if (!sameSrc) {
          el.src = url;
          loadedUrlRef.current = url;
        }
        el.addEventListener("canplay", start, { once: true });
      }
    } catch {
      onBlocked();
    }
  };

  const beginMerged = (fromIdx: number, seq: number) => {
    const el = elRef.current;
    const m = mergedRef.current;
    if (!el || !m || m.key !== episodeKey || seqRef.current !== seq) return;
    const startIdx = Math.max(0, Math.min(fromIdx, m.segments.length - 1));
    const seg = m.segments[startIdx];
    const firstItem = timeline[startIdx];
    modeRef.current = "auto";
    setStatus("playing");
    setCurrentTl(startIdx);
    setCurrentKind(firstItem ? firstItem.kind : null);
    if (firstItem && firstItem.kind === "talk" && firstItem.lineIndex != null) {
      setCurrentLine(firstItem.lineIndex);
    }
    playAt(el, m.url, seg ? seg.start + 0.01 : 0, {
      shouldPlay: () =>
        seqRef.current === seq &&
        modeRef.current === "auto" &&
        statusRef.current === "playing",
      onBlocked: () => {
        // The element was unlocked inside the tap, so this should not
        // happen; if a webview still refuses, freeze as paused so the
        // 再開 button (a fresh tap) continues from the same position.
        if (seqRef.current === seq && modeRef.current === "auto") {
          setStatus("paused");
        }
      },
    });
    setupMediaSession();
  };

  const startAuto = (fromIdx: number) => {
    if (timeline.length === 0) return;
    const seq = ++seqRef.current;
    const el = getEl();
    if (!el) return;
    setSingleLine(null);
    setSingleLoading(null);
    singleEndRef.current = null;
    if (mergedRef.current?.key === episodeKey) {
      // Already merged (replay / prev / next): seek and play at once.
      beginMerged(fromIdx, seq);
      return;
    }
    // Unlock the element inside this tap: it starts looping a silent
    // clip now, which marks it user-activated; when the merged track
    // is ready after the preload, the same element continues with its
    // src swapped — no new gesture is needed at that point. The decode
    // context is also created/resumed here, inside the gesture.
    const dctx = ensureCtx();
    if (dctx && dctx.state !== "running") void dctx.resume().catch(() => {});
    try {
      if (!silenceUrlRef.current) silenceUrlRef.current = makeSilenceUrl();
      el.loop = true;
      if (loadedUrlRef.current !== silenceUrlRef.current) {
        el.src = silenceUrlRef.current;
        loadedUrlRef.current = silenceUrlRef.current;
      }
      const p = el.play();
      if (p) p.catch(() => {});
    } catch {
      /* ignore */
    }
    modeRef.current = "auto";
    setStatus("loading");
    void (async () => {
      const ok = await buildMerged(seq);
      if (seqRef.current !== seq) return;
      if (!ok) {
        // No playable audio in this episode at all.
        modeRef.current = null;
        setLoadState(null);
        setStatus("finished");
        return;
      }
      // Let the completed state (100% / 読み込み完了) show briefly
      // before playback begins.
      await sleepMs(900);
      if (seqRef.current !== seq) return;
      setLoadState(null);
      beginMerged(fromIdx, seq);
    })();
  };

  const pauseAuto = () => {
    if (statusRef.current !== "playing") return;
    const el = elRef.current;
    if (el) {
      try {
        el.pause();
      } catch {
        /* ignore */
      }
    }
    setStatus("paused");
  };

  const resumeAuto = () => {
    if (statusRef.current !== "paused") return;
    const el = elRef.current;
    if (!el) return;
    setStatus("playing");
    try {
      const p = el.play();
      if (p) {
        p.catch(() => {
          if (statusRef.current === "playing") setStatus("paused");
        });
      }
    } catch {
      /* ignore */
    }
  };

  const stopAuto = () => {
    seqRef.current++;
    modeRef.current = null;
    singleEndRef.current = null;
    const el = elRef.current;
    if (el) {
      try {
        el.pause();
        el.loop = false;
      } catch {
        /* ignore */
      }
    }
    setStatus("idle");
    setCurrentTl(null);
    setCurrentLine(null);
    setCurrentKind(null);
    setBusy(false);
    setSingleLine(null);
    setSingleLoading(null);
    setLoadState(null);
  };

  const playSingle = (lineIdx: number) => {
    if (singleLine === lineIdx || singleLoading === lineIdx) {
      seqRef.current++;
      modeRef.current = null;
      singleEndRef.current = null;
      const el = elRef.current;
      if (el) {
        try {
          el.pause();
        } catch {
          /* ignore */
        }
      }
      setSingleLine(null);
      setSingleLoading(null);
      return;
    }
    const line = lines[lineIdx];
    if (!line || line.voiceUrls.length === 0) return;
    const seq = ++seqRef.current;
    const el = getEl();
    if (!el) return;
    try {
      el.pause();
    } catch {
      /* ignore */
    }
    setStatus("idle");
    setCurrentTl(null);
    setCurrentKind(null);
    setBusy(false);
    setLoadState(null);
    // If this episode's merged track is already built, play just this
    // line's segment of it (same background-safe element, seeked to
    // the segment; playback stops at the segment's real end).
    const m = mergedRef.current;
    if (m && m.key === episodeKey) {
      const tlIdx = timeline.findIndex(
        (it) => it.kind === "talk" && it.lineIndex === lineIdx,
      );
      const seg = tlIdx >= 0 ? m.segments[tlIdx] : undefined;
      if (seg) {
        modeRef.current = "single";
        singleEndRef.current = seg.start + seg.dur;
        setSingleLine(lineIdx);
        setCurrentLine(lineIdx);
        playAt(el, m.url, seg.start + 0.01, {
          shouldPlay: () => modeRef.current === "single",
          onBlocked: () => finishSingle(),
        });
        return;
      }
    }
    // Otherwise resolve just this line's own file and play it directly.
    // The file is fetched (with referrerPolicy no-referrer, like every
    // other sekai.best request) and played from a blob URL: pointing
    // the media element at the CDN URL directly still sends this
    // site's Referer, which Cloudflare 403s (the element's
    // referrerpolicy attribute is not honoured for media loads).
    setSingleLoading(lineIdx);
    void (async () => {
      for (const c of line.voiceUrls) {
        if (seqRef.current !== seq) return;
        let url: string | null = null;
        try {
          const r = await api.getAudio({ url: c });
          url = r.url;
        } catch {
          url = null;
        }
        if (!url) continue;
        if (seqRef.current !== seq) return;
        let blobUrl: string | null = null;
        try {
          const res = await fetch(url, { referrerPolicy: "no-referrer" });
          if (!res.ok) continue;
          blobUrl = URL.createObjectURL(await res.blob());
        } catch {
          continue;
        }
        if (seqRef.current !== seq) {
          if (blobUrl) URL.revokeObjectURL(blobUrl);
          return;
        }
        try {
          el.loop = false;
          if (singleBlobUrlRef.current) {
            URL.revokeObjectURL(singleBlobUrlRef.current);
            singleBlobUrlRef.current = null;
          }
          el.src = blobUrl;
          singleBlobUrlRef.current = blobUrl;
          loadedUrlRef.current = blobUrl;
          await el.play();
        } catch {
          if (blobUrl) URL.revokeObjectURL(blobUrl);
          singleBlobUrlRef.current = null;
          continue;
        }
        if (seqRef.current !== seq) return;
        modeRef.current = "single";
        singleEndRef.current = null;
        setSingleLoading(null);
        setSingleLine(lineIdx);
        setCurrentLine(lineIdx);
        return;
      }
      if (seqRef.current === seq) setSingleLoading(null);
    })();
  };

  // Stop all playback when the episode changes or the reader unmounts.
  // A merged file built for another episode is revoked and dropped, so
  // memory stays bounded to roughly one episode of audio at a time.
  useEffect(() => {
    window.scrollTo({ top: 0 });
    seqRef.current++;
    modeRef.current = null;
    singleEndRef.current = null;
    const el = elRef.current;
    if (el) {
      try {
        el.pause();
        el.loop = false;
      } catch {
        /* ignore */
      }
    }
    setStatus("idle");
    setCurrentTl(null);
    setCurrentLine(null);
    setCurrentKind(null);
    setBusy(false);
    setSingleLine(null);
    setSingleLoading(null);
    setLoadState(null);
    if (singleBlobUrlRef.current) {
      URL.revokeObjectURL(singleBlobUrlRef.current);
      singleBlobUrlRef.current = null;
    }
    if (mergedRef.current && mergedRef.current.key !== episodeKey) {
      URL.revokeObjectURL(mergedRef.current.url);
      mergedRef.current = null;
      loadedUrlRef.current = null;
    }
    urlBufferCacheRef.current.clear();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [episode.scenarioId]);

  useEffect(
    () => () => {
      seqRef.current++;
      const el = elRef.current;
      elRef.current = null;
      if (el) {
        try {
          el.pause();
          el.removeAttribute("src");
        } catch {
          /* ignore */
        }
      }
      const actx = actxRef.current;
      actxRef.current = null;
      if (actx) void actx.close().catch(() => {});
      if (mergedRef.current) {
        URL.revokeObjectURL(mergedRef.current.url);
        mergedRef.current = null;
      }
      if (singleBlobUrlRef.current) {
        URL.revokeObjectURL(singleBlobUrlRef.current);
        singleBlobUrlRef.current = null;
      }
      if (silenceUrlRef.current) {
        URL.revokeObjectURL(silenceUrlRef.current);
        silenceUrlRef.current = null;
      }
    },
    [],
  );

  // While auto-play is running, poll the element's position so the
  // highlight and progress track the audio even when timeupdate events
  // are sparse. The poll pauses in the background together with the
  // page, but the audio itself (a plain media element playing one
  // file) does not; the UI re-syncs on the next poll / timeupdate /
  // visibility change.
  useEffect(() => {
    if (status !== "playing") return;
    syncFromElement();
    const id = setInterval(() => syncFromElement(), 250);
    const onVis = () => syncFromElement();
    document.addEventListener("visibilitychange", onVis);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVis);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, episodeKey]);

  // Keep the currently playing line visible during auto-play.
  useEffect(() => {
    if (currentLine == null) return;
    if (status !== "playing" && status !== "paused") return;
    lineRefs.current[currentLine]?.scrollIntoView({
      behavior: "smooth",
      block: "center",
    });
  }, [currentLine, status]);

  const speakerMeta = useMemo(() => {
    const map = new Map<string, { color: string; characterId: number | null }>();
    let fallbackCount = 0;
    for (const line of scenario.data?.lines ?? []) {
      if (!line.speaker) continue;
      const existing = map.get(line.speaker);
      if (!existing) {
        const charaColor =
          line.characterId != null ? CHARA_COLORS[line.characterId] : undefined;
        if (charaColor) {
          map.set(line.speaker, { color: charaColor, characterId: line.characterId });
        } else {
          map.set(line.speaker, {
            color:
              SPEAKER_COLORS[fallbackCount % SPEAKER_COLORS.length] ?? "#008fc4",
            characterId: null,
          });
          fallbackCount += 1;
        }
      } else if (existing.characterId == null && line.characterId != null) {
        const charaColor = CHARA_COLORS[line.characterId];
        if (charaColor) {
          map.set(line.speaker, { color: charaColor, characterId: line.characterId });
        }
      }
    }
    return map;
  }, [scenario.data]);

  const jp = lang === "jp";
  const meta = unitMeta(story.unit);
  const autoActive = status === "playing" || status === "paused";
  const talkCount = lines.length;
  const loadPct =
    loadState && loadState.total > 0
      ? Math.round((loadState.loaded / loadState.total) * 100)
      : loadState?.phase === "done"
        ? 100
        : 0;

  return (
    <div className="min-h-screen bg-[var(--bg)]">
      <div className="mx-auto w-full max-w-3xl px-4 pb-16 pt-safe">
        <div className="mt-4 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex min-w-0 items-center gap-1 rounded-full bg-[var(--surface)] px-4 py-2 text-sm font-bold text-[var(--accent-strong)] shadow-sm ring-1 ring-[var(--border)]"
          >
            <ChevronLeft size={18} className="shrink-0" />
            <span className="truncate">{story.title}</span>
          </button>
          <FavButton
            active={isFav}
            label={jp ? "お気に入り" : "Favorite"}
            onClick={onToggleFav}
          />
        </div>

        <div
          className="mt-4 rounded-[var(--radius)] px-5 py-4"
          style={{ background: meta ? meta.soft : "var(--surface-soft)" }}
        >
          <p className="text-xs font-bold text-[var(--dim)]">
            {episode.label ??
              (jp
                ? `第${episode.episodeNo}話 / 全${story.episodes.length}話`
                : `Episode ${episode.episodeNo} of ${story.episodes.length}`)}
          </p>
          <h1 className="mt-1 font-display text-2xl font-extrabold leading-snug">
            {episode.title}
          </h1>
        </div>

        {scenario.isPending ? (
          <p className="py-16 text-center text-[var(--dim)]">{t.loading}</p>
        ) : scenario.isError ? (
          <div className="py-16 text-center">
            <p className="text-[var(--dim)]">
              {scenario.error instanceof Error
                ? scenario.error.message
                : t.readError}
            </p>
            <button
              type="button"
              onClick={() => void scenario.refetch()}
              className="mt-4 rounded-full bg-[var(--accent)] px-5 py-2 font-bold text-white"
            >
              {t.retry}
            </button>
          </div>
        ) : (
          <>
            <div
              className="sticky top-2 z-20 mt-4 rounded-[var(--radius)] bg-[var(--surface)] p-4 shadow-[var(--shadow-lg)] ring-1 ring-[var(--border)]"
              role="group"
              aria-label={t.audioLabel}
            >
              {status === "loading" ? (
                loadState?.phase === "done" ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="inline-flex items-center gap-1.5 font-display text-sm font-extrabold text-[var(--accent-strong)]">
                      <CheckCircle2 size={18} /> {t.loadDone}
                      {(loadState?.total ?? 0) > 0 &&
                        ` · ${loadState?.loaded ?? 0} / ${loadState?.total ?? 0} ${t.filesUnit}（100%）`}
                    </p>
                    {(loadState?.failed ?? 0) > 0 && (
                      <span className="text-[13px] text-[var(--dim)]">
                        {loadState?.failed} {t.loadFailedNote}
                      </span>
                    )}
                  </div>
                ) : (
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="inline-flex items-center gap-1.5 font-display text-sm font-extrabold text-[var(--accent-strong)]">
                        <Loader2 size={17} className="animate-spin" />
                        {t.loadAudio}… {loadState?.loaded ?? 0} /{" "}
                        {loadState?.total ?? 0} {t.filesUnit}（{loadPct}%）
                      </p>
                      <button
                        type="button"
                        onClick={stopAuto}
                        className="inline-flex items-center gap-1.5 rounded-full bg-[var(--surface)] px-4 py-2 text-sm font-bold shadow-sm ring-1 ring-[var(--border)]"
                      >
                        <Square size={15} /> {t.loadCancel}
                      </button>
                    </div>
                    <div
                      className="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-[var(--surface-soft)]"
                      role="progressbar"
                      aria-label={t.loadAudio}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={loadPct}
                    >
                      <div
                        className="h-full rounded-full bg-[var(--accent)] transition-all duration-300"
                        style={{ width: `${loadPct}%` }}
                      />
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-[var(--dim)]">
                      {loadState?.current && (
                        <span>
                          {t.nowLoading}: {loadState.current}
                        </span>
                      )}
                      {(loadState?.failed ?? 0) > 0 && (
                        <span>
                          {loadState?.failed} {t.loadFailedNote}
                        </span>
                      )}
                    </div>
                  </div>
                )
              ) : status === "finished" ? (
                <div className="flex flex-wrap items-center gap-2">
                  <p className="inline-flex items-center gap-1.5 font-display text-sm font-extrabold text-[var(--accent-strong)]">
                    <CheckCircle2 size={18} /> {t.finishedMsg}
                  </p>
                  <button
                    type="button"
                    onClick={() => startAuto(0)}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 py-2 text-sm font-bold text-white shadow-sm"
                  >
                    <RotateCcw size={16} /> {t.fromStart}
                  </button>
                  <button
                    type="button"
                    onClick={stopAuto}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[var(--surface)] px-4 py-2 text-sm font-bold shadow-sm ring-1 ring-[var(--border)]"
                  >
                    <Square size={15} /> {t.stop}
                  </button>
                </div>
              ) : !autoActive ? (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => startAuto(0)}
                    disabled={timeline.length === 0}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-5 py-2.5 font-display text-sm font-extrabold text-white shadow-sm disabled:opacity-50"
                  >
                    <Play size={17} /> {t.autoPlay}
                  </button>
                  {singleLine != null && (
                    <button
                      type="button"
                      onClick={stopAuto}
                      className="inline-flex items-center gap-1.5 rounded-full bg-[var(--surface)] px-4 py-2 text-sm font-bold shadow-sm ring-1 ring-[var(--border)]"
                    >
                      <Square size={15} /> {t.stop}
                    </button>
                  )}
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  {status === "playing" ? (
                    <button
                      type="button"
                      onClick={pauseAuto}
                      className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 py-2 text-sm font-bold text-white shadow-sm"
                    >
                      <Pause size={16} /> {t.pause}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={resumeAuto}
                      className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 py-2 text-sm font-bold text-white shadow-sm"
                    >
                      <Play size={16} /> {t.resume}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={stopAuto}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[var(--surface)] px-4 py-2 text-sm font-bold shadow-sm ring-1 ring-[var(--border)]"
                  >
                    <Square size={15} /> {t.stop}
                  </button>
                  <button
                    type="button"
                    aria-label={t.prevLine}
                    disabled={currentTl == null || currentTl <= 0}
                    onClick={() =>
                      currentTl != null && startAuto(currentTl - 1)
                    }
                    className="inline-flex items-center gap-1 rounded-full bg-[var(--surface)] px-3.5 py-2 text-sm font-bold shadow-sm ring-1 ring-[var(--border)] disabled:opacity-40"
                  >
                    <SkipBack size={16} /> {t.prevLine}
                  </button>
                  <button
                    type="button"
                    aria-label={t.nextLine}
                    disabled={
                      currentTl == null || currentTl >= timeline.length - 1
                    }
                    onClick={() =>
                      currentTl != null && startAuto(currentTl + 1)
                    }
                    className="inline-flex items-center gap-1 rounded-full bg-[var(--surface)] px-3.5 py-2 text-sm font-bold shadow-sm ring-1 ring-[var(--border)] disabled:opacity-40"
                  >
                    {t.nextLine} <SkipForward size={16} />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      startAuto(currentTl ?? 0)
                    }
                    className="inline-flex items-center gap-1.5 rounded-full bg-[var(--surface)] px-3.5 py-2 text-sm font-bold shadow-sm ring-1 ring-[var(--border)]"
                  >
                    <RotateCcw size={15} /> {t.replay}
                  </button>
                </div>
              )}
              <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-[var(--dim)]">
                {autoActive && currentTl != null && (
                  <span className="font-bold text-[var(--accent-strong)]">
                    {busy
                      ? t.preparing
                      : currentKind === "se"
                        ? t.playingSe
                        : t.playingVoice}
                    {" · "}
                    {currentTl + 1} / {timeline.length}
                    {currentLine != null &&
                      ` · ${jp ? "セリフ" : "Line"} ${currentLine + 1} / ${talkCount}`}
                  </span>
                )}
                {status === "finished" && (
                  <span>
                    {jp
                      ? "この話の最後まで再生しました。次の話へは下のボタンから進めます。"
                      : "Played to the end of this episode. Use the button below for the next episode."}
                  </span>
                )}
                {status === "idle" && singleLine == null && (
                  <span>{t.autoHint}</span>
                )}
              </div>
            </div>

            <div className="mt-5 space-y-4">
              {lines.map((line, i) => {
                const sm = line.speaker
                  ? speakerMeta.get(line.speaker)
                  : undefined;
                const color = sm?.color ?? "#008fc4";
                const isCurrent =
                  currentLine === i &&
                  (autoActive || singleLine === i || status === "finished");
                const isPlayingThis = singleLine === i || (autoActive && currentLine === i && currentKind === "talk");
                const playBtn =
                  line.voiceUrls.length > 0 ? (
                    <button
                      type="button"
                      aria-label={
                        singleLine === i || singleLoading === i
                          ? t.stopLine
                          : t.playLine
                      }
                      aria-pressed={singleLine === i}
                      onClick={() => playSingle(i)}
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full shadow-sm ring-1 transition ${
                        isPlayingThis
                          ? "bg-[var(--accent)] text-white ring-[var(--accent)]"
                          : "bg-white text-[var(--accent-strong)] ring-[var(--border)] hover:ring-[var(--accent)]"
                      }`}
                    >
                      {singleLoading === i ? (
                        <Loader2 size={17} className="animate-spin" />
                      ) : singleLine === i ? (
                        <Square size={14} />
                      ) : (
                        <Play size={17} className="ml-0.5" />
                      )}
                    </button>
                  ) : null;
                return line.speaker ? (
                  <div
                    key={i}
                    ref={(el) => {
                      lineRefs.current[i] = el;
                    }}
                    className={`flex gap-3 rounded-2xl p-2 transition ${
                      isCurrent
                        ? "bg-[var(--surface)] shadow-sm ring-2 ring-[var(--accent)]"
                        : ""
                    }`}
                  >
                    <CharaIcon
                      characterId={sm?.characterId ?? null}
                      name={line.speaker}
                      color={color}
                    />
                    <div className="min-w-0 flex-1">
                      <p
                        className="font-display text-sm font-extrabold"
                        style={{ color: readableColor(color) }}
                      >
                        {line.speaker}
                      </p>
                      <p className="whitespace-pre-line text-[16px] leading-[1.85] text-[var(--text)]">
                        {line.body}
                      </p>
                    </div>
                    {playBtn}
                  </div>
                ) : (
                  <div
                    key={i}
                    ref={(el) => {
                      lineRefs.current[i] = el;
                    }}
                    className={`flex items-start gap-2 rounded-2xl p-2 transition ${
                      isCurrent
                        ? "bg-[var(--surface)] shadow-sm ring-2 ring-[var(--accent)]"
                        : ""
                    }`}
                  >
                    <p className="min-w-0 flex-1 whitespace-pre-line px-2 text-center text-[15px] italic leading-[1.85] text-[var(--dim)]">
                      {line.body}
                    </p>
                    {playBtn}
                  </div>
                );
              })}
            </div>
          </>
        )}

        <div className="mt-10 grid grid-cols-2 gap-3 border-t border-[var(--border)] pt-5">
          {onPrev ? (
            <button
              type="button"
              onClick={onPrev}
              className="inline-flex w-full items-center justify-center gap-1 whitespace-nowrap rounded-full bg-[var(--surface)] px-4 py-2.5 text-sm font-bold shadow-sm ring-1 ring-[var(--border)]"
            >
              <ChevronLeft size={16} /> {t.prevEp}
              <span className="hidden max-w-[10rem] truncate font-normal text-[var(--dim)] sm:inline">
                {story.episodes[episodeIdx - 1]?.title}
              </span>
            </button>
          ) : (
            <span />
          )}
          {onNext ? (
            <button
              type="button"
              onClick={onNext}
              className="inline-flex w-full items-center justify-center gap-1 whitespace-nowrap rounded-full bg-[var(--accent)] px-4 py-2.5 text-sm font-bold text-white shadow-sm"
            >
              <span className="hidden max-w-[10rem] truncate font-normal text-white/85 sm:inline">
                {story.episodes[episodeIdx + 1]?.title}
              </span>
              {t.nextEp} <ChevronRight size={16} />
            </button>
          ) : (
            <span />
          )}
        </div>
      </div>
    </div>
  );
}

type ScenarioData = ApiResponse<typeof api, "getScenario">;
type ScenarioTlItem = ScenarioData["timeline"][number];

interface EpProgress {
  loaded: number;
  total: number;
  failed: number;
  current: string;
  done: boolean;
}

// ------------------------------------------------------------ continuous view
// Shows every episode of one story on a single scrolling page (a clear
// divider with episode number + title per episode) and plays the audio
// continuously across episodes. The audio engine is the Reader's merged
// -track design applied per episode: each episode's voices/SE are
// decoded and mixed into ONE WAV track (background-safe plain media
// element playback), and the NEXT episode's track is built in the
// background while the current one plays, so the `ended` of one track
// hands over to the next track immediately. While a hand-over build is
// still running, the element loops the silent unlock clip to keep the
// audio session alive, then swaps to the track as soon as it is ready.
// Merged tracks and decoded buffers are kept only for the current
// episode ± 1, so memory stays bounded no matter how long the story is.
function ContinuousReader({
  story,
  region,
  lang,
  isFav,
  onToggleFav,
  onBack,
  t,
}: {
  story: Story;
  region: Region;
  lang: Region;
  isFav: boolean;
  onToggleFav: () => void;
  onBack: () => void;
  t: ReaderT;
}) {
  const jp = lang === "jp";
  const meta = unitMeta(story.unit);
  const episodeCount = story.episodes.length;

  const scenarioQueries = useQueries({
    queries: story.episodes.map((ep) => ({
      queryKey: [
        "scenario",
        region,
        story.kind,
        story.assetbundleName,
        ep.scenarioId,
      ] as const,
      queryFn: () =>
        api.getScenario({
          region,
          kind: story.kind,
          bundle: story.assetbundleName,
          scenarioId: ep.scenarioId,
        }),
    })),
  });

  const episodesData = useMemo<(ScenarioData | null)[]>(
    () => scenarioQueries.map((q) => q.data ?? null),
    [scenarioQueries],
  );
  const dataRef = useRef<(ScenarioData | null)[]>([]);
  dataRef.current = episodesData;

  // ------------------------------------------------------------ audio engine
  const elRef = useRef<HTMLAudioElement | null>(null);
  const actxRef = useRef<AudioContext | null>(null);
  const silenceUrlRef = useRef<string | null>(null);
  const loadedUrlRef = useRef<string | null>(null);
  const mergedMapRef = useRef(
    new Map<number, { url: string; segments: { start: number; dur: number }[] }>(),
  );
  const buildsRef = useRef(new Map<number, Promise<boolean>>());
  const bufferCachesRef = useRef(
    new Map<number, Map<string, AudioBuffer | null>>(),
  );
  const progressRef = useRef(new Map<number, EpProgress>());
  const seqRef = useRef(0);
  const modeRef = useRef<"auto" | null>(null);
  const statusRef = useRef<AutoStatus>("idle");
  const posRef = useRef<{ ep: number; tl: number } | null>(null);
  const curLineRef = useRef<number | null>(null);
  const fgEpRef = useRef<number | null>(null);
  const sectionRefs = useRef(new Map<number, HTMLElement>());
  const lineElRefs = useRef(new Map<string, HTMLElement>());

  const [status, setStatusState] = useState<AutoStatus>("idle");
  const [curEp, setCurEp] = useState<number | null>(null);
  const [curTl, setCurTl] = useState<number | null>(null);
  const [curLine, setCurLine] = useState<number | null>(null);
  const [curKind, setCurKind] = useState<"talk" | "se" | null>(null);
  const [loadNote, setLoadNote] = useState("");
  const [fgEp, setFgEp] = useState<number | null>(null);
  const [loadState, setLoadState] = useState<{
    phase: "loading" | "done";
    loaded: number;
    total: number;
    failed: number;
    current: string;
  } | null>(null);
  const [epListOpen, setEpListOpen] = useState(false);

  const setMediaSessionState = (s: AutoStatus) => {
    try {
      const ms = (
        navigator as unknown as {
          mediaSession?: { playbackState: string };
        }
      ).mediaSession;
      if (ms) {
        ms.playbackState =
          s === "playing" ? "playing" : s === "paused" ? "paused" : "none";
      }
    } catch {
      /* ignore */
    }
  };

  const setStatus = (s: AutoStatus) => {
    statusRef.current = s;
    setStatusState(s);
    setMediaSessionState(s);
  };

  const setPos = (ep: number, tl: number) => {
    posRef.current = { ep, tl };
    setCurEp(ep);
    setCurTl(tl);
    const item = dataRef.current[ep]?.timeline[tl];
    setCurKind(item ? item.kind : null);
    if (item && item.kind === "talk" && item.lineIndex != null) {
      setCurLine(item.lineIndex);
    }
  };

  const nextPlayableEp = (from: number): number | null => {
    for (let i = Math.max(0, from); i < episodeCount; i++) {
      const d = dataRef.current[i];
      if (d && d.timeline.length > 0) return i;
    }
    return null;
  };

  const buildSteps = (): { ep: number; tl: number }[] => {
    const out: { ep: number; tl: number }[] = [];
    dataRef.current.forEach((d, ep) => {
      if (!d) return;
      d.timeline.forEach((_, tl) => out.push({ ep, tl }));
    });
    return out;
  };

  const labelForItem = (
    data: ScenarioData,
    item: ScenarioTlItem,
  ): string => {
    if (item.kind === "talk" && item.lineIndex != null) {
      const speaker = data.lines[item.lineIndex]?.speaker;
      return speaker
        ? `${t.lineWord} ${item.lineIndex + 1}（${speaker}）`
        : `${t.lineWord} ${item.lineIndex + 1}`;
    }
    return item.seId ? `${t.seWord} ${item.seId}` : t.seWord;
  };

  const getEl = (): HTMLAudioElement | null => {
    if (elRef.current) return elRef.current;
    try {
      const el = new Audio();
      el.preload = "auto";
      el.setAttribute("referrerpolicy", "no-referrer");
      el.addEventListener("timeupdate", () => syncFromElement());
      el.addEventListener("ended", () => handleEnded());
      elRef.current = el;
      return el;
    } catch {
      return null;
    }
  };

  const ensureCtx = (): AudioContext | null => {
    if (actxRef.current) return actxRef.current;
    try {
      const AC =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AC) return null;
      actxRef.current = new AC();
      return actxRef.current;
    } catch {
      return null;
    }
  };

  const setupMediaSession = (epIdx: number) => {
    try {
      const nav = navigator as unknown as {
        mediaSession?: {
          metadata: unknown;
          setActionHandler: (
            action: string,
            handler: (() => void) | null,
          ) => void;
        };
      };
      const ms = nav.mediaSession;
      if (!ms) return;
      const MM = (
        window as unknown as {
          MediaMetadata?: new (init: {
            title?: string;
            artist?: string;
          }) => unknown;
        }
      ).MediaMetadata;
      if (MM) {
        ms.metadata = new MM({
          title: story.episodes[epIdx]?.title ?? story.title,
          artist: story.title,
        });
      }
      ms.setActionHandler("play", () => resumeAuto());
      ms.setActionHandler("pause", () => pauseAuto());
      ms.setActionHandler("previoustrack", () => stepNav(-1));
      ms.setActionHandler("nexttrack", () => stepNav(1));
      ms.setActionHandler("stop", () => stopAuto());
    } catch {
      /* ignore */
    }
  };

  const decodeBuffer = (
    ctx: AudioContext,
    data: ArrayBuffer,
  ): Promise<AudioBuffer | null> =>
    new Promise((resolve) => {
      let settled = false;
      const ok = (b: AudioBuffer) => {
        if (!settled) {
          settled = true;
          resolve(b);
        }
      };
      const ng = () => {
        if (!settled) {
          settled = true;
          resolve(null);
        }
      };
      try {
        const p = ctx.decodeAudioData(data, ok, ng);
        if (p && typeof p.then === "function") p.then(ok, ng);
      } catch {
        ng();
      }
    });

  const TRACK_RATE = 22050;

  const downmixBuffer = async (
    buf: AudioBuffer,
  ): Promise<AudioBuffer | null> => {
    try {
      const len = Math.max(1, Math.ceil(buf.duration * TRACK_RATE));
      const off = new OfflineAudioContext(1, len, TRACK_RATE);
      const src = off.createBufferSource();
      src.buffer = buf;
      src.connect(off.destination);
      src.start();
      return await off.startRendering();
    } catch {
      return null;
    }
  };

  const fetchDecode = async (
    sourceUrl: string,
  ): Promise<AudioBuffer | null> => {
    const ctx = ensureCtx();
    if (!ctx) return null;
    try {
      const r = await api.getAudio({ url: sourceUrl });
      if (!r.url) return null;
      const res = await fetch(r.url, { referrerPolicy: "no-referrer" });
      if (!res.ok) return null;
      const data = await res.arrayBuffer();
      if (data.byteLength === 0) return null;
      const decoded = await decodeBuffer(ctx, data);
      if (!decoded) return null;
      return (await downmixBuffer(decoded)) ?? decoded;
    } catch {
      return null;
    }
  };

  const resolveToBuffer = async (
    cache: Map<string, AudioBuffer | null>,
    candidates: string[],
  ): Promise<AudioBuffer | null> => {
    for (const c of candidates) {
      if (cache.has(c)) {
        const cached = cache.get(c) ?? null;
        if (cached) return cached;
        continue;
      }
      const buf = await fetchDecode(c);
      cache.set(c, buf);
      if (buf) return buf;
    }
    return null;
  };

  // Builds (or reuses) the merged WAV track for one episode. Progress
  // is always recorded in progressRef; the control bar mirrors it only
  // for the foreground episode (fgEpRef), so background prefetch builds
  // never disturb the visible loading UI.
  const buildTrack = (epIdx: number): Promise<boolean> => {
    if (mergedMapRef.current.has(epIdx)) return Promise.resolve(true);
    const inflight = buildsRef.current.get(epIdx);
    if (inflight) return inflight;
    const data = dataRef.current[epIdx];
    if (!data || data.timeline.length === 0) return Promise.resolve(false);
    const timeline = data.timeline;
    let cache = bufferCachesRef.current.get(epIdx);
    if (!cache) {
      cache = new Map<string, AudioBuffer | null>();
      bufferCachesRef.current.set(epIdx, cache);
    }
    const cacheRef = cache;
    const p = (async (): Promise<boolean> => {
      const hasAudio = timeline.map(
        (item) =>
          (item.kind === "talk" ? item.voiceUrls : item.seUrls).length > 0,
      );
      const total = hasAudio.filter(Boolean).length;
      const prog: EpProgress = {
        loaded: 0,
        total,
        failed: 0,
        current: "",
        done: false,
      };
      progressRef.current.set(epIdx, prog);
      const buffers: (AudioBuffer | null)[] = timeline.map(() => null);
      let cursor = 0;
      const worker = async () => {
        while (cursor < timeline.length) {
          const ti = cursor;
          cursor += 1;
          const item = timeline[ti];
          if (!item || !hasAudio[ti]) continue;
          prog.current = labelForItem(data, item);
          buffers[ti] = await resolveToBuffer(
            cacheRef,
            item.kind === "talk" ? item.voiceUrls : item.seUrls,
          );
          prog.loaded += 1;
          if (!buffers[ti]) prog.failed += 1;
        }
      };
      await Promise.all([worker(), worker(), worker(), worker()]);
      if (!buffers.some((b) => b)) {
        prog.done = true;
        return false;
      }
      const segments: { start: number; dur: number }[] = [];
      let tcur = 0;
      timeline.forEach((item, i) => {
        const buf = buffers[i] ?? null;
        tcur += Math.min(Math.max(item.delay, 0), 1.5);
        const start = tcur;
        const dur = buf ? buf.duration : hasAudio[i] ? 0.45 : 0.65;
        segments.push({ start, dur });
        tcur += dur;
        if (i < timeline.length - 1) tcur += 0.18;
      });
      let url: string;
      try {
        const mix = new OfflineAudioContext(
          1,
          Math.max(1, Math.ceil(tcur * TRACK_RATE)),
          TRACK_RATE,
        );
        timeline.forEach((item, i) => {
          const buf = buffers[i] ?? null;
          const seg = segments[i];
          if (!buf || !seg) return;
          const src = mix.createBufferSource();
          src.buffer = buf;
          const gain = mix.createGain();
          gain.gain.value = Math.min(1, Math.max(0, item.volume));
          src.connect(gain);
          gain.connect(mix.destination);
          src.start(seg.start);
        });
        const rendered = await mix.startRendering();
        url = URL.createObjectURL(encodeWavMono(rendered));
      } catch {
        prog.done = true;
        return false;
      }
      mergedMapRef.current.set(epIdx, { url, segments });
      prog.done = true;
      return true;
    })();
    buildsRef.current.set(epIdx, p);
    void p.then(() => {
      if (buildsRef.current.get(epIdx) === p) buildsRef.current.delete(epIdx);
    });
    return p;
  };

  // Same play-after-src-swap handling as the Reader's playAt: the seek
  // waits for the new resource, play is deferred until canplay, and a
  // watchdog retries play() if the swap swallowed the request.
  const playAt = (
    el: HTMLAudioElement,
    url: string,
    pos: number,
    opts: { shouldPlay: () => boolean; onBlocked: () => void },
  ) => {
    const { shouldPlay, onBlocked } = opts;
    try {
      el.loop = false;
      const sameSrc = loadedUrlRef.current === url;
      const seek = () => {
        try {
          el.currentTime = pos;
        } catch {
          /* ignore */
        }
      };
      const start = () => {
        if (!shouldPlay()) return;
        seek();
        try {
          const p = el.play();
          if (p) p.catch(onBlocked);
        } catch {
          onBlocked();
        }
        window.setTimeout(() => {
          if (
            shouldPlay() &&
            el.paused &&
            !el.ended &&
            loadedUrlRef.current === url
          ) {
            try {
              const p2 = el.play();
              if (p2) p2.catch(onBlocked);
            } catch {
              /* ignore */
            }
          }
        }, 1500);
      };
      if (sameSrc && el.readyState >= 1) {
        start();
      } else {
        if (!sameSrc) {
          el.src = url;
          loadedUrlRef.current = url;
        }
        el.addEventListener("canplay", start, { once: true });
      }
    } catch {
      onBlocked();
    }
  };

  const beginPlay = (ep: number, tl: number, seq: number) => {
    const el = elRef.current;
    const m = mergedMapRef.current.get(ep);
    const data = dataRef.current[ep];
    if (!el || !m || !data || seqRef.current !== seq) return;
    const startIdx = Math.max(0, Math.min(tl, m.segments.length - 1));
    const seg = m.segments[startIdx];
    modeRef.current = "auto";
    setStatus("playing");
    setPos(ep, startIdx);
    playAt(el, m.url, seg ? seg.start + 0.01 : 0, {
      shouldPlay: () =>
        seqRef.current === seq &&
        modeRef.current === "auto" &&
        statusRef.current === "playing",
      onBlocked: () => {
        if (seqRef.current === seq && modeRef.current === "auto") {
          setStatus("paused");
        }
      },
    });
    setupMediaSession(ep);
  };

  // Unlocks the element inside a user tap by looping the silent clip,
  // so a src swap after a long preload needs no fresh gesture.
  const unlockWithSilence = (el: HTMLAudioElement) => {
    const dctx = ensureCtx();
    if (dctx && dctx.state !== "running") void dctx.resume().catch(() => {});
    try {
      if (!silenceUrlRef.current) silenceUrlRef.current = makeSilenceUrl();
      el.loop = true;
      if (loadedUrlRef.current !== silenceUrlRef.current) {
        el.src = silenceUrlRef.current;
        loadedUrlRef.current = silenceUrlRef.current;
      }
      const p = el.play();
      if (p) p.catch(() => {});
    } catch {
      /* ignore */
    }
  };

  // Waits for an episode's track (building it in the foreground with
  // progress shown), then starts playing it at `tl`. Episodes whose
  // audio cannot be built at all are skipped forward.
  const startAfterBuild = (ep: number, tl: number, seq: number, note: string) => {
    fgEpRef.current = ep;
    setFgEp(ep);
    setLoadNote(note);
    setStatus("loading");
    void (async () => {
      const ok = await buildTrack(ep);
      if (seqRef.current !== seq) return;
      if (!ok) {
        const nxt = nextPlayableEp(ep + 1);
        if (nxt == null) {
          modeRef.current = null;
          setLoadState(null);
          setStatus("finished");
          return;
        }
        advanceTo(nxt, seq);
        return;
      }
      // Show the completed state (100% / 読み込み完了) briefly first.
      await sleepMs(700);
      if (seqRef.current !== seq) return;
      setLoadState(null);
      beginPlay(ep, tl, seq);
    })();
  };

  const advanceTo = (ep: number, seq: number) => {
    if (mergedMapRef.current.has(ep)) {
      setLoadState(null);
      beginPlay(ep, 0, seq);
      return;
    }
    // Keep the audio session alive on the silence loop while the next
    // episode's track is built, then swap to it.
    const el = elRef.current;
    if (el) unlockWithSilence(el);
    startAfterBuild(ep, 0, seq, t.loadingNextEp);
  };

  const startPlayback = (ep: number, tl: number) => {
    const data = dataRef.current[ep];
    if (!data || data.timeline.length === 0) return;
    const seq = ++seqRef.current;
    const el = getEl();
    if (!el) return;
    if (mergedMapRef.current.has(ep)) {
      beginPlay(ep, tl, seq);
      return;
    }
    unlockWithSilence(el);
    modeRef.current = "auto";
    startAfterBuild(ep, tl, seq, t.loadAudio);
  };

  // Handover at the end of an episode: the next episode's scenario
  // may still be loading (all episodes fetch in parallel on mount).
  // nextPlayableEp() cannot tell "not loaded yet" from "failed to
  // load", so without this the player would silently skip a slow
  // episode. When the next episode is still pending, wait for its
  // query instead of skipping it; the effect below resumes playback
  // as soon as the data arrives.
  const waitingRef = useRef<{ ep: number; seq: number } | null>(null);

  const handleEnded = () => {
    if (modeRef.current !== "auto") return;
    const pos = posRef.current;
    const from = pos ? pos.ep + 1 : 0;
    const seq = ++seqRef.current;
    if (
      from < episodeCount &&
      scenarioQueries[from]?.isPending &&
      !dataRef.current[from]
    ) {
      waitingRef.current = { ep: from, seq };
      fgEpRef.current = from;
      setFgEp(from);
      setLoadNote(t.loadingNextEp);
      setStatus("loading");
      return;
    }
    const next = nextPlayableEp(from);
    if (next == null) {
      modeRef.current = null;
      setCurKind(null);
      setStatus("finished");
      return;
    }
    advanceTo(next, seq);
  };

  // Resume a handover that waited for the next episode's scenario.
  useEffect(() => {
    const w = waitingRef.current;
    if (w == null) return;
    if (seqRef.current !== w.seq) {
      waitingRef.current = null;
      return;
    }
    const q = scenarioQueries[w.ep];
    if (!q || q.isPending) return;
    waitingRef.current = null;
    const d = dataRef.current[w.ep];
    if (d && d.timeline.length > 0) {
      advanceTo(w.ep, w.seq);
      return;
    }
    const next = nextPlayableEp(w.ep + 1);
    if (next == null) {
      modeRef.current = null;
      setCurKind(null);
      setStatus("finished");
      return;
    }
    advanceTo(next, w.seq);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [episodesData]);

  const syncFromElement = () => {
    const el = elRef.current;
    const pos = posRef.current;
    if (!el || !pos || modeRef.current !== "auto") return;
    const m = mergedMapRef.current.get(pos.ep);
    if (!m || loadedUrlRef.current !== m.url) return;
    const p = el.currentTime;
    let idx = m.segments.length - 1;
    for (let i = 0; i < m.segments.length; i++) {
      const s = m.segments[i];
      if (s && p < s.start + s.dur) {
        idx = i;
        break;
      }
    }
    if (idx < 0 || idx === pos.tl) return;
    setPos(pos.ep, idx);
  };

  const pauseAuto = () => {
    if (statusRef.current !== "playing") return;
    const el = elRef.current;
    if (el) {
      try {
        el.pause();
      } catch {
        /* ignore */
      }
    }
    setStatus("paused");
  };

  const resumeAuto = () => {
    if (statusRef.current !== "paused") return;
    const el = elRef.current;
    if (!el) return;
    setStatus("playing");
    try {
      const p = el.play();
      if (p) {
        p.catch(() => {
          if (statusRef.current === "playing") setStatus("paused");
        });
      }
    } catch {
      /* ignore */
    }
  };

  const stopAuto = () => {
    seqRef.current++;
    modeRef.current = null;
    waitingRef.current = null;
    fgEpRef.current = null;
    setFgEp(null);
    const el = elRef.current;
    if (el) {
      try {
        el.pause();
        el.loop = false;
      } catch {
        /* ignore */
      }
    }
    posRef.current = null;
    setStatus("idle");
    setCurEp(null);
    setCurTl(null);
    setCurLine(null);
    setCurKind(null);
    setLoadState(null);
  };

  const stepNav = (dir: 1 | -1) => {
    const pos = posRef.current;
    if (!pos) return;
    const steps = buildSteps();
    const gi = steps.findIndex((s) => s.ep === pos.ep && s.tl === pos.tl);
    if (gi < 0) return;
    const target = steps[gi + dir];
    if (!target) return;
    startPlayback(target.ep, target.tl);
  };

  const playFromLine = (ep: number, lineIdx: number) => {
    if (
      statusRef.current === "playing" &&
      posRef.current?.ep === ep &&
      curLineRef.current === lineIdx
    ) {
      pauseAuto();
      return;
    }
    const data = dataRef.current[ep];
    if (!data) return;
    const tl = data.timeline.findIndex(
      (it) => it.kind === "talk" && it.lineIndex === lineIdx,
    );
    startPlayback(ep, tl >= 0 ? tl : 0);
  };
  curLineRef.current = curLine;

  const jumpToEpisode = (ep: number) => {
    setEpListOpen(false);
    sectionRefs.current.get(ep)?.scrollIntoView({
      behavior: "smooth",
      block: "start",
    });
    if (
      statusRef.current === "playing" ||
      statusRef.current === "paused" ||
      statusRef.current === "loading"
    ) {
      startPlayback(ep, 0);
    }
  };

  // Mirror the foreground build's progress into the control bar.
  useEffect(() => {
    if (status !== "loading") return;
    const sync = () => {
      const fg = fgEpRef.current;
      if (fg == null) return;
      const prog = progressRef.current.get(fg);
      if (!prog) return;
      setLoadState({
        phase: prog.done ? "done" : "loading",
        loaded: prog.loaded,
        total: prog.total,
        failed: prog.failed,
        current: prog.current,
      });
    };
    sync();
    const id = setInterval(sync, 200);
    return () => clearInterval(id);
  }, [status]);

  // Prefetch the next episode's merged track while the current one
  // plays (or is paused), and prune tracks/buffers outside the
  // current ± 1 episode window so memory stays bounded.
  useEffect(() => {
    if (status !== "playing" && status !== "paused") return;
    if (curEp == null) return;
    const n = nextPlayableEp(curEp + 1);
    if (n != null) void buildTrack(n);
    for (const k of [...mergedMapRef.current.keys()]) {
      if (k < curEp - 1 || k > curEp + 1) {
        const m = mergedMapRef.current.get(k);
        if (m) URL.revokeObjectURL(m.url);
        mergedMapRef.current.delete(k);
        bufferCachesRef.current.delete(k);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [curEp, status, episodesData]);

  // Position poll (highlight/progress) — pauses in the background with
  // the page, but the media element's audio does not.
  useEffect(() => {
    if (status !== "playing") return;
    syncFromElement();
    const id = setInterval(() => syncFromElement(), 250);
    const onVis = () => syncFromElement();
    document.addEventListener("visibilitychange", onVis);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVis);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, curEp]);

  // Keep the currently playing line visible.
  useEffect(() => {
    if (curEp == null || curLine == null) return;
    if (status !== "playing" && status !== "paused") return;
    lineElRefs.current
      .get(`${curEp}:${curLine}`)
      ?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [curEp, curLine, status]);

  // Full cleanup on unmount.
  useEffect(
    () => () => {
      seqRef.current++;
      const el = elRef.current;
      elRef.current = null;
      if (el) {
        try {
          el.pause();
          el.removeAttribute("src");
        } catch {
          /* ignore */
        }
      }
      const actx = actxRef.current;
      actxRef.current = null;
      if (actx) void actx.close().catch(() => {});
      for (const m of mergedMapRef.current.values()) {
        URL.revokeObjectURL(m.url);
      }
      mergedMapRef.current.clear();
      if (silenceUrlRef.current) {
        URL.revokeObjectURL(silenceUrlRef.current);
        silenceUrlRef.current = null;
      }
    },
    [],
  );

  const autoActive = status === "playing" || status === "paused";
  const firstPlayable = nextPlayableEp(0);
  const anySteps = episodesData.some((d) => d && d.timeline.length > 0);
  const curData = curEp != null ? (episodesData[curEp] ?? null) : null;
  const totalLines = episodesData.reduce(
    (a, d) => a + (d?.lines.length ?? 0),
    0,
  );
  const linesBeforeCur =
    curEp != null
      ? episodesData
          .slice(0, curEp)
          .reduce((a, d) => a + (d?.lines.length ?? 0), 0)
      : 0;
  const globalLinePos =
    curEp != null && curLine != null ? linesBeforeCur + curLine + 1 : 0;
  const overallPct =
    totalLines > 0 && globalLinePos > 0
      ? Math.min(100, Math.round((globalLinePos / totalLines) * 100))
      : 0;
  const loadPct =
    loadState && loadState.total > 0
      ? Math.round((loadState.loaded / loadState.total) * 100)
      : loadState?.phase === "done"
        ? 100
        : 0;
  const steps = buildSteps();
  const globalStepIdx =
    curEp != null && curTl != null
      ? steps.findIndex((s) => s.ep === curEp && s.tl === curTl)
      : -1;

  return (
    <div className="min-h-screen bg-[var(--bg)]">
      <div className="mx-auto w-full max-w-3xl px-4 pb-16 pt-safe">
        <div className="mt-4 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex min-w-0 items-center gap-1 rounded-full bg-[var(--surface)] px-4 py-2 text-sm font-bold text-[var(--accent-strong)] shadow-sm ring-1 ring-[var(--border)]"
          >
            <ChevronLeft size={18} className="shrink-0" />
            <span className="truncate">{story.title}</span>
          </button>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              aria-expanded={epListOpen}
              onClick={() => setEpListOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-full bg-[var(--surface)] px-4 py-2 text-sm font-bold text-[var(--accent-strong)] shadow-sm ring-1 ring-[var(--border)]"
            >
              <List size={16} /> {t.epList}
            </button>
            <FavButton
              active={isFav}
              label={jp ? "お気に入り" : "Favorite"}
              onClick={onToggleFav}
            />
          </div>
        </div>

        {epListOpen && (
          <ol className="mt-3 space-y-1.5 rounded-[var(--radius)] bg-[var(--surface)] p-3 shadow-sm ring-1 ring-[var(--border)]">
            {story.episodes.map((ep, i) => (
              <li key={ep.scenarioId}>
                <button
                  type="button"
                  onClick={() => jumpToEpisode(i)}
                  aria-current={curEp === i ? "true" : undefined}
                  className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm transition ${
                    curEp === i
                      ? "bg-[var(--surface-soft)] font-bold text-[var(--accent-strong)]"
                      : "hover:bg-[var(--surface-soft)]"
                  }`}
                >
                  <span className="w-14 shrink-0 text-xs font-bold text-[var(--dim)]">
                    {ep.label ?? (jp ? `第${ep.episodeNo}話` : `Ep. ${ep.episodeNo}`)}
                  </span>
                  <span className="min-w-0 flex-1 truncate">{ep.title}</span>
                  {curEp === i && autoActive && (
                    <span className="shrink-0 text-xs font-bold">
                      {status === "playing" ? (jp ? "再生中" : "Playing") : (jp ? "一時停止中" : "Paused")}
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ol>
        )}

        <div
          className="mt-4 rounded-[var(--radius)] px-5 py-4"
          style={{ background: meta ? meta.soft : "var(--surface-soft)" }}
        >
          <p className="text-xs font-bold text-[var(--dim)]">
            {t.watchAll}
            {jp
              ? `（第1話〜第${episodeCount}話）`
              : ` (Episodes 1–${episodeCount})`}
          </p>
          <h1 className="mt-1 font-display text-2xl font-extrabold leading-snug">
            {story.title}
          </h1>
          <div className="mt-2">
            <UnitChips story={story} region={lang} detail />
          </div>
        </div>

        <div
          className="sticky top-2 z-20 mt-4 rounded-[var(--radius)] bg-[var(--surface)] p-4 shadow-[var(--shadow-lg)] ring-1 ring-[var(--border)]"
          role="group"
          aria-label={t.audioLabel}
        >
          {status === "loading" ? (
            loadState?.phase === "done" ? (
              <div className="flex flex-wrap items-center gap-2">
                <p className="inline-flex items-center gap-1.5 font-display text-sm font-extrabold text-[var(--accent-strong)]">
                  <CheckCircle2 size={18} /> {t.loadDone}
                  {(loadState?.total ?? 0) > 0 &&
                    ` · ${loadState?.loaded ?? 0} / ${loadState?.total ?? 0} ${t.filesUnit}（100%）`}
                </p>
                {(loadState?.failed ?? 0) > 0 && (
                  <span className="text-[13px] text-[var(--dim)]">
                    {loadState?.failed} {t.loadFailedNote}
                  </span>
                )}
              </div>
            ) : (
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="inline-flex items-center gap-1.5 font-display text-sm font-extrabold text-[var(--accent-strong)]">
                    <Loader2 size={17} className="animate-spin" />
                    {loadNote || t.loadAudio}
                    {fgEp != null &&
                      ` · ${jp ? `第${fgEp + 1}話` : `Episode ${fgEp + 1}`}`}
                    {` — ${loadState?.loaded ?? 0} / ${loadState?.total ?? 0} ${t.filesUnit}（${loadPct}%）`}
                  </p>
                  <button
                    type="button"
                    onClick={stopAuto}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[var(--surface)] px-4 py-2 text-sm font-bold shadow-sm ring-1 ring-[var(--border)]"
                  >
                    <Square size={15} /> {t.loadCancel}
                  </button>
                </div>
                <div
                  className="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-[var(--surface-soft)]"
                  role="progressbar"
                  aria-label={t.loadAudio}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={loadPct}
                >
                  <div
                    className="h-full rounded-full bg-[var(--accent)] transition-all duration-300"
                    style={{ width: `${loadPct}%` }}
                  />
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-[var(--dim)]">
                  {loadState?.current && (
                    <span>
                      {t.nowLoading}: {loadState.current}
                    </span>
                  )}
                  {(loadState?.failed ?? 0) > 0 && (
                    <span>
                      {loadState?.failed} {t.loadFailedNote}
                    </span>
                  )}
                </div>
              </div>
            )
          ) : status === "finished" ? (
            <div className="flex flex-wrap items-center gap-2">
              <p className="inline-flex items-center gap-1.5 font-display text-sm font-extrabold text-[var(--accent-strong)]">
                <CheckCircle2 size={18} /> {t.allFinishedMsg}
              </p>
              <button
                type="button"
                onClick={() =>
                  firstPlayable != null && startPlayback(firstPlayable, 0)
                }
                className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 py-2 text-sm font-bold text-white shadow-sm"
              >
                <RotateCcw size={16} /> {t.fromStart}
              </button>
              <button
                type="button"
                onClick={stopAuto}
                className="inline-flex items-center gap-1.5 rounded-full bg-[var(--surface)] px-4 py-2 text-sm font-bold shadow-sm ring-1 ring-[var(--border)]"
              >
                <Square size={15} /> {t.stop}
              </button>
            </div>
          ) : !autoActive ? (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  firstPlayable != null && startPlayback(firstPlayable, 0)
                }
                disabled={!anySteps}
                className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-5 py-2.5 font-display text-sm font-extrabold text-white shadow-sm disabled:opacity-50"
              >
                <Play size={17} /> {t.playAll}
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              {status === "playing" ? (
                <button
                  type="button"
                  onClick={pauseAuto}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 py-2 text-sm font-bold text-white shadow-sm"
                >
                  <Pause size={16} /> {t.pause}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={resumeAuto}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 py-2 text-sm font-bold text-white shadow-sm"
                >
                  <Play size={16} /> {t.resume}
                </button>
              )}
              <button
                type="button"
                onClick={stopAuto}
                className="inline-flex items-center gap-1.5 rounded-full bg-[var(--surface)] px-4 py-2 text-sm font-bold shadow-sm ring-1 ring-[var(--border)]"
              >
                <Square size={15} /> {t.stop}
              </button>
              <button
                type="button"
                aria-label={t.prevLine}
                disabled={globalStepIdx <= 0}
                onClick={() => stepNav(-1)}
                className="inline-flex items-center gap-1 rounded-full bg-[var(--surface)] px-3.5 py-2 text-sm font-bold shadow-sm ring-1 ring-[var(--border)] disabled:opacity-40"
              >
                <SkipBack size={16} /> {t.prevLine}
              </button>
              <button
                type="button"
                aria-label={t.nextLine}
                disabled={
                  globalStepIdx < 0 || globalStepIdx >= steps.length - 1
                }
                onClick={() => stepNav(1)}
                className="inline-flex items-center gap-1 rounded-full bg-[var(--surface)] px-3.5 py-2 text-sm font-bold shadow-sm ring-1 ring-[var(--border)] disabled:opacity-40"
              >
                {t.nextLine} <SkipForward size={16} />
              </button>
              <button
                type="button"
                onClick={() =>
                  curEp != null && startPlayback(curEp, curTl ?? 0)
                }
                className="inline-flex items-center gap-1.5 rounded-full bg-[var(--surface)] px-3.5 py-2 text-sm font-bold shadow-sm ring-1 ring-[var(--border)]"
              >
                <RotateCcw size={15} /> {t.replay}
              </button>
            </div>
          )}
          <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-[var(--dim)]">
            {autoActive && curEp != null && (
              <span className="font-bold text-[var(--accent-strong)]">
                {curKind === "se" ? t.playingSe : t.playingVoice}
                {" · "}
                {jp
                  ? `第${curEp + 1}話 / 全${episodeCount}話`
                  : `Episode ${curEp + 1} / ${episodeCount}`}
                {curTl != null && curData != null &&
                  ` · ${curTl + 1} / ${curData.timeline.length}`}
                {curLine != null && curData != null &&
                  ` · ${jp ? "セリフ" : "Line"} ${curLine + 1} / ${curData.lines.length}`}
                {totalLines > 0 && globalLinePos > 0 &&
                  ` · ${jp ? "全体" : "Overall"} ${globalLinePos} / ${totalLines}（${overallPct}%）`}
              </span>
            )}
            {status === "idle" && <span>{t.continuousHint}</span>}
          </div>
          {autoActive && totalLines > 0 && (
            <div
              className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-soft)]"
              role="progressbar"
              aria-label={jp ? "全体の進捗" : "Overall progress"}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={overallPct}
            >
              <div
                className="h-full rounded-full bg-[var(--accent)] transition-all duration-300"
                style={{ width: `${overallPct}%` }}
              />
            </div>
          )}
        </div>

        {story.episodes.map((ep, epIdx) => (
          <ContinuousEpisodeSection
            key={ep.scenarioId}
            story={story}
            episode={ep}
            lang={lang}
            data={episodesData[epIdx] ?? null}
            isPending={scenarioQueries[epIdx]?.isPending ?? true}
            isError={scenarioQueries[epIdx]?.isError ?? false}
            errorMessage={
              scenarioQueries[epIdx]?.error instanceof Error
                ? scenarioQueries[epIdx]?.error.message
                : null
            }
            onRetry={() => void scenarioQueries[epIdx]?.refetch()}
            activeLine={curEp === epIdx ? curLine : null}
            highlightActive={curEp === epIdx && (autoActive || status === "finished")}
            isCurrentEp={curEp === epIdx}
            isPlaying={status === "playing"}
            onPlayFromEp={() => startPlayback(epIdx, 0)}
            onPlayFromLine={(lineIdx) => playFromLine(epIdx, lineIdx)}
            registerSection={(el) => {
              if (el) sectionRefs.current.set(epIdx, el);
              else sectionRefs.current.delete(epIdx);
            }}
            registerLine={(lineIdx, el) => {
              const key = `${epIdx}:${lineIdx}`;
              if (el) lineElRefs.current.set(key, el);
              else lineElRefs.current.delete(key);
            }}
            t={t}
          />
        ))}
      </div>
    </div>
  );
}

function ContinuousEpisodeSection({
  story,
  episode,
  lang,
  data,
  isPending,
  isError,
  errorMessage,
  onRetry,
  activeLine,
  highlightActive,
  isCurrentEp,
  isPlaying,
  onPlayFromEp,
  onPlayFromLine,
  registerSection,
  registerLine,
  t,
}: {
  story: Story;
  episode: Episode;
  lang: Region;
  data: ScenarioData | null;
  isPending: boolean;
  isError: boolean;
  errorMessage: string | null;
  onRetry: () => void;
  activeLine: number | null;
  highlightActive: boolean;
  isCurrentEp: boolean;
  isPlaying: boolean;
  onPlayFromEp: () => void;
  onPlayFromLine: (lineIdx: number) => void;
  registerSection: (el: HTMLElement | null) => void;
  registerLine: (lineIdx: number, el: HTMLElement | null) => void;
  t: ReaderT;
}) {
  const jp = lang === "jp";
  const meta = unitMeta(story.unit);
  const lines = data?.lines ?? [];

  const speakerMeta = useMemo(() => {
    const map = new Map<string, { color: string; characterId: number | null }>();
    let fallbackCount = 0;
    for (const line of lines) {
      if (!line.speaker) continue;
      const existing = map.get(line.speaker);
      if (!existing) {
        const charaColor =
          line.characterId != null ? CHARA_COLORS[line.characterId] : undefined;
        if (charaColor) {
          map.set(line.speaker, {
            color: charaColor,
            characterId: line.characterId,
          });
        } else {
          map.set(line.speaker, {
            color:
              SPEAKER_COLORS[fallbackCount % SPEAKER_COLORS.length] ?? "#008fc4",
            characterId: null,
          });
          fallbackCount += 1;
        }
      } else if (existing.characterId == null && line.characterId != null) {
        const charaColor = CHARA_COLORS[line.characterId];
        if (charaColor) {
          map.set(line.speaker, { color: charaColor, characterId: line.characterId });
        }
      }
    }
    return map;
  }, [lines]);

  return (
    <section
      ref={registerSection}
      aria-label={episode.title}
      className="mt-8 scroll-mt-44"
    >
      <div
        className="overflow-hidden rounded-[var(--radius)] shadow-sm ring-1 ring-[var(--border)]"
        style={{ background: meta ? meta.soft : "var(--surface-soft)" }}
      >
        {episode.imageUrl && (
          <Thumb
            src={episode.imageUrl}
            alt=""
            className="h-28 w-full object-cover sm:h-36"
            tint={meta ? meta.soft : "var(--surface-soft)"}
          />
        )}
        <div className="px-5 py-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs font-bold text-[var(--dim)]">
                {episode.label ??
                  (jp
                    ? `第${episode.episodeNo}話 / 全${story.episodes.length}話`
                    : `Episode ${episode.episodeNo} of ${story.episodes.length}`)}
              </p>
              <h2 className="mt-1 font-display text-xl font-extrabold leading-snug">
                {episode.title}
              </h2>
            </div>
            <button
              type="button"
              onClick={onPlayFromEp}
              disabled={!data}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[var(--surface)] px-3.5 py-2 text-sm font-bold text-[var(--accent-strong)] shadow-sm ring-1 ring-[var(--border)] disabled:opacity-40"
            >
              <Play size={15} /> {t.playFromEp}
            </button>
          </div>
          {isCurrentEp && (
            <p className="mt-1.5 text-xs font-bold text-[var(--accent-strong)]">
              {isPlaying
                ? jp
                  ? "再生中の話です"
                  : "Now playing"
                : jp
                  ? "現在の話です"
                  : "Current episode"}
            </p>
          )}
        </div>
      </div>

      {isPending ? (
        <p className="py-10 text-center text-[var(--dim)]">{t.loading}</p>
      ) : isError ? (
        <div className="py-10 text-center">
          <p className="text-[var(--dim)]">{errorMessage ?? t.readError}</p>
          <button
            type="button"
            onClick={onRetry}
            className="mt-4 rounded-full bg-[var(--accent)] px-5 py-2 font-bold text-white"
          >
            {t.retry}
          </button>
        </div>
      ) : (
        <div className="mt-5 space-y-4">
          {lines.map((line, i) => {
            const sm = line.speaker ? speakerMeta.get(line.speaker) : undefined;
            const color = sm?.color ?? "#008fc4";
            const isCurrent = highlightActive && activeLine === i;
            const playBtn =
              line.voiceUrls.length > 0 ? (
                <button
                  type="button"
                  aria-label={t.playFromLine}
                  aria-pressed={isCurrent && isPlaying}
                  onClick={() => onPlayFromLine(i)}
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full shadow-sm ring-1 transition ${
                    isCurrent
                      ? "bg-[var(--accent)] text-white ring-[var(--accent)]"
                      : "bg-white text-[var(--accent-strong)] ring-[var(--border)] hover:ring-[var(--accent)]"
                  }`}
                >
                  {isCurrent && isPlaying ? (
                    <Pause size={15} />
                  ) : (
                    <Play size={17} className="ml-0.5" />
                  )}
                </button>
              ) : null;
            return line.speaker ? (
              <div
                key={i}
                ref={(el) => registerLine(i, el)}
                className={`flex gap-3 rounded-2xl p-2 transition ${
                  isCurrent
                    ? "bg-[var(--surface)] shadow-sm ring-2 ring-[var(--accent)]"
                    : ""
                }`}
              >
                <CharaIcon
                  characterId={sm?.characterId ?? null}
                  name={line.speaker}
                  color={color}
                />
                <div className="min-w-0 flex-1">
                  <p
                    className="font-display text-sm font-extrabold"
                    style={{ color: readableColor(color) }}
                  >
                    {line.speaker}
                  </p>
                  <p className="whitespace-pre-line text-[16px] leading-[1.85] text-[var(--text)]">
                    {line.body}
                  </p>
                </div>
                {playBtn}
              </div>
            ) : (
              <div
                key={i}
                ref={(el) => registerLine(i, el)}
                className={`flex items-start gap-2 rounded-2xl p-2 transition ${
                  isCurrent
                    ? "bg-[var(--surface)] shadow-sm ring-2 ring-[var(--accent)]"
                    : ""
                }`}
              >
                <p className="min-w-0 flex-1 whitespace-pre-line px-2 text-center text-[15px] italic leading-[1.85] text-[var(--dim)]">
                  {line.body}
                </p>
                {playBtn}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
