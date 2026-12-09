// Static-site API: the same data the Muse Space fetched through server
// actions, now fetched directly from the browser. The `region` here is
// the *story content* language only: titles, outlines, dialogue, voices
// and images come from that region's server. The page UI itself is always
// Japanese (see App.tsx); there is no fallback to the other region's data.
// In particular, a story that exists in the JP master DB but not in the EN
// master DB is simply absent from the EN catalog and is never shown in EN.
// GitHub Pages hosts only
// static files, so there is no server and no proxy:
//  - Catalog metadata: Sekai master DB mirror on GitHub Pages
//      JP: https://sekai-world.github.io/sekai-master-db-diff/
//      EN: https://sekai-world.github.io/sekai-master-db-en-diff/
//  - Dialogue text: scenario assets on the sekai.best storage CDN
//      JP: https://storage.sekai.best/sekai-jp-assets/
//      EN: https://storage.sekai.best/sekai-en-assets/
//      event: event_story/{bundle}/scenario/{scenarioId}.asset
//      unit:  scenario/unitstory/{chapterBundle}/{scenarioId}.asset
// Both origins send CORS headers (sekai-world.github.io: `*`;
// storage.sekai.best: reflects the request origin), so direct fetches,
// <img> tags and <audio> playback all work from
// https://uepon0111.github.io/story/ without a proxy.
// Images and audio are returned as their direct CDN URLs; only
// favorites are persisted, in localStorage (no server, no database).

export type Region = "jp" | "en";

export interface Episode {
  episodeNo: number;
  label: string | null;
  title: string;
  scenarioId: string;
  imageUrl: string | null;
}

export interface Story {
  kind: "event" | "unit";
  storyKey: string;
  title: string;
  unit: string | null;
  unitSeq: number | null;
  chapterNo: number | null;
  assetbundleName: string;
  outline: string | null;
  startAt: number | null;
  closedAt: number | null;
  bannerUrl: string | null;
  episodes: Episode[];
}

export interface ScenarioLine {
  speaker: string;
  body: string;
  characterId: number | null;
  voiceId: string | null;
  voiceUrls: string[];
}

export interface TimelineItem {
  kind: "talk" | "se";
  lineIndex: number | null;
  voiceUrls: string[];
  seUrls: string[];
  seId: string | null;
  volume: number;
  delay: number;
}

export interface ScenarioData {
  lines: ScenarioLine[];
  timeline: TimelineItem[];
}

const MASTER_BASE: Record<Region, string> = {
  jp: "https://sekai-world.github.io/sekai-master-db-diff",
  en: "https://sekai-world.github.io/sekai-master-db-en-diff",
};
const ASSET_BASE: Record<Region, string> = {
  jp: "https://storage.sekai.best/sekai-jp-assets",
  en: "https://storage.sekai.best/sekai-en-assets",
};

const FAVORITES_KEY = "sekai-favorites-v1";

interface RawEvent {
  id: number;
  name: string;
  assetbundleName: string;
  startAt?: number;
  closedAt?: number;
  unit?: string;
  eventType?: string;
}
interface RawEventStory {
  id: number;
  eventId: number;
  outline?: string;
  assetbundleName: string;
  eventStoryEpisodes?: {
    episodeNo: number;
    title: string;
    scenarioId: string;
    assetbundleName?: string;
  }[];
}
interface RawEventStoryUnit {
  id: number;
  seq?: number;
  eventStoryId: number;
  unit: string;
  eventStoryUnitRelation: string;
}
interface RawUnitStories {
  unit: string;
  seq: number;
  chapters?: {
    chapterNo: number;
    title: string;
    assetbundleName: string;
    episodes?: {
      episodeNo: number;
      episodeNoLabel?: string;
      title: string;
      scenarioId: string;
      assetbundleName?: string;
    }[];
  }[];
}
interface RawCharacter2d {
  id: number;
  characterType: string;
  characterId: number;
  assetName?: string;
  unit?: string;
}

// ---------------------------------------------------------------------------
// Audio URL resolution (voices + sound effects; BGM is out of scope).
// Mirrors sekai-viewer's storyLoader.ts:
//  - Voice: sound/scenario/voice/{ScenarioId}/{VoiceId}.mp3, where
//    ScenarioId passes through scenarioIdToAssetbundleName (event numbers
//    167-176 in the id are shifted by +1, plus a small typo map).
//  - partvoice VoiceIds often live outside the scenario folder; the
//    fallbacks are sound/scenario/part_voice/{chara}/{VoiceId}.mp3 and
//    sound/scenario/voice/part_voice_{chara}/{VoiceId}.mp3, where
//    chara = "{assetName}_{unit}" of the line's character2d. A normalized
//    VoiceId variant (sekai-viewer voiceFinder's normalizeVoiceName) is
//    also tried. Candidates are returned in priority order; the client
//    tries each until one loads, and a line whose candidates all fail is
//    silently skipped.
//  - SE: se_event* -> event_story/{middle}/scenario_se/{Se}.mp3;
//    otherwise sound/scenario/se/{pack}/{Se}.mp3 with pack se_pack00001
//    for numbers <= 528 and se_pack00001_b above that. Both packs are
//    returned as candidates because some ids (e.g. suffixed variants)
//    live in the other pack.
// ---------------------------------------------------------------------------
function scenarioIdToAssetbundleName(scenarioId: string): string {
  let result = scenarioId;
  const eventMatch = result.match(/event_(\d+)/);
  if (eventMatch) {
    const eventNumber = parseInt(eventMatch[1] ?? "0", 10);
    if (eventNumber > 166 && eventNumber < 177) {
      result = result.replace(/event_(\d+)/, `event_${eventNumber + 1}`);
    }
  }
  const map: Record<string, string> = {
    "areatalk03_266(20230607修正)": "areatalk03_266",
    "★4冬弥・泉_前半": "012043_touya01",
    "★4司・千秋_前半": "013042_tsukasa01",
    "★4類・夏目_後半": "016042_rui02",
    connect_live_collaboration_ensta_story: "collaboration_es_prequel_01",
    "ログインストーリー（OP）": "collaboration_es_op_01",
    "ログインストーリー（ED）": "collaboration_es_ed_01",
    connect_live_01_band: "connect_live_01_lon_01",
    connect_live_01_idol: "connect_live_01_mmj_01",
    connect_live_01_night: "connect_live_01_nig_01",
    story_connect_live_thanksgiving_4th_anv:
      "story_connect_live_4th_anniversary_01",
  };
  return map[result] ?? result;
}

function normalizeVoiceName(name: string): string {
  return name
    .replace(/_([0-9]{1,3})[abc]_/, "_$1_")
    .replace(/_[abc0-9]$/, "");
}

function voiceCandidates(args: {
  assetBase: string;
  bundleName: string;
  voiceId: string;
  chara: string | null;
}): string[] {
  const { assetBase, bundleName, voiceId, chara } = args;
  const out: string[] = [];
  const push = (u: string) => {
    if (!out.includes(u)) out.push(u);
  };
  push(`${assetBase}/sound/scenario/voice/${bundleName}/${voiceId}.mp3`);
  // Some source VoiceIds carry a trailing space and the CDN file really
  // is named with that space (verified: voice_ev_band_01_1_40_04␣.mp3 is
  // 200, without the space is 404), so the raw id goes first; the trimmed
  // variant covers the opposite data error.
  const trimmed = voiceId.trim();
  if (trimmed !== voiceId && trimmed.length > 0) {
    push(`${assetBase}/sound/scenario/voice/${bundleName}/${trimmed}.mp3`);
  }
  const normalized = normalizeVoiceName(trimmed);
  if (normalized !== trimmed) {
    push(`${assetBase}/sound/scenario/voice/${bundleName}/${normalized}.mp3`);
  }
  if (voiceId.startsWith("partvoice") && chara) {
    if (chara.startsWith("v2_") || chara.startsWith("clb")) {
      push(
        `${assetBase}/sound/scenario/voice/part_voice_${chara}/${voiceId}.mp3`,
      );
      if (normalized !== voiceId) {
        push(
          `${assetBase}/sound/scenario/voice/part_voice_${chara}/${normalized}.mp3`,
        );
      }
    } else {
      push(`${assetBase}/sound/scenario/part_voice/${chara}/${voiceId}.mp3`);
      push(
        `${assetBase}/sound/scenario/voice/part_voice_${chara}/${voiceId}.mp3`,
      );
      if (normalized !== voiceId) {
        push(
          `${assetBase}/sound/scenario/part_voice/${chara}/${normalized}.mp3`,
        );
        push(
          `${assetBase}/sound/scenario/voice/part_voice_${chara}/${normalized}.mp3`,
        );
      }
    }
  }
  return out;
}

function seCandidates(assetBase: string, se: string): string[] {
  if (se.startsWith("se_event")) {
    const middle = se.split("_").slice(1, -1).join("_");
    if (!middle) return [];
    return [`${assetBase}/event_story/${middle}/scenario_se/${se}.mp3`];
  }
  const numMatch = se.match(/^se(\d+)/);
  const num = numMatch ? parseInt(numMatch[1] ?? "0", 10) : NaN;
  const primary =
    !Number.isNaN(num) && num <= 528 ? "se_pack00001" : "se_pack00001_b";
  const secondary =
    primary === "se_pack00001" ? "se_pack00001_b" : "se_pack00001";
  return [
    `${assetBase}/sound/scenario/se/${primary}/${se}.mp3`,
    `${assetBase}/sound/scenario/se/${secondary}/${se}.mp3`,
  ];
}

const ALLOWED_IMAGE_HOSTS = new Set([
  "storage.sekai.best",
  "raw.githubusercontent.com",
]);

function isAllowedImageUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    return (
      u.protocol === "https:" &&
      ALLOWED_IMAGE_HOSTS.has(u.hostname) &&
      /\.(webp|png|jpe?g)$/i.test(u.pathname)
    );
  } catch {
    return false;
  }
}

function isAllowedAudioUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    return (
      u.protocol === "https:" &&
      u.hostname === "storage.sekai.best" &&
      /\.mp3$/i.test(u.pathname)
    );
  } catch {
    return false;
  }
}

async function fetchJson(url: string): Promise<unknown> {
  const res = await fetch(url, {
    headers: { accept: "application/json" },
    referrerPolicy: "no-referrer",
  });
  if (!res.ok) {
    throw new Error(`fetch failed (${res.status}): ${url}`);
  }
  return (await res.json()) as unknown;
}

async function fetchJsonOptional(url: string): Promise<unknown | null> {
  try {
    return await fetchJson(url);
  } catch {
    return null;
  }
}

// character2ds.json is fetched once per region and shared by every
// scenario load in the session (the all-episodes view loads many
// episodes at once).
const character2dCache = new Map<
  Region,
  Promise<Map<number, RawCharacter2d>>
>();

function loadCharacter2dFull(
  region: Region,
): Promise<Map<number, RawCharacter2d>> {
  const cached = character2dCache.get(region);
  if (cached) return cached;
  const p = (async (): Promise<Map<number, RawCharacter2d>> => {
    try {
      const raw = (await fetchJson(
        `${MASTER_BASE[region]}/character2ds.json`,
      )) as RawCharacter2d[];
      const map = new Map<number, RawCharacter2d>();
      for (const c of raw) {
        if (c && typeof c.id === "number") map.set(c.id, c);
      }
      return map;
    } catch {
      return new Map();
    }
  })();
  character2dCache.set(region, p);
  return p;
}

// ---------------------------------------------------------------------------
// Event-story unit resolution (user-specified rule, eventStoryUnits.json
// only, joined by eventStories.id === eventStoryId):
//   1. A "main" relation exists -> that unit, and only that unit.
//   2. No main: count the distinct "sub" units, excluding "none". If
//      exactly one distinct sub unit remains, that unit (the Memories
//      events 221/222/226/227).
//   3. Otherwise — two or more distinct sub units, subs that are only
//      "none", or no sub rows at all — the literal "mixed".
// events.json's `unit`, the banner character, and event-card aggregation
// are NOT used: events.json is "none" for many old events, and no other
// source may override the rule above.
// ---------------------------------------------------------------------------
function resolveEventUnit(args: { relations: RawEventStoryUnit[] }): string {
  const mainRow = args.relations.find(
    (r) => r.eventStoryUnitRelation === "main" && r.unit && r.unit !== "none",
  );
  if (mainRow) return mainRow.unit;
  const subUnits = new Set(
    args.relations
      .filter((r) => r.eventStoryUnitRelation === "sub")
      .map((r) => r.unit)
      .filter((u) => u && u !== "none"),
  );
  if (subUnits.size === 1) return [...subUnits][0] ?? "mixed";
  return "mixed";
}

async function buildRegionStories(region: Region): Promise<Story[]> {
  const base = MASTER_BASE[region];
  const assetBase = ASSET_BASE[region];
  const [eventsRaw, eventStoriesRaw, unitStoriesRaw, eventStoryUnitsRaw] =
    await Promise.all([
      fetchJson(`${base}/events.json`),
      fetchJson(`${base}/eventStories.json`),
      fetchJson(`${base}/unitStories.json`),
      fetchJsonOptional(`${base}/eventStoryUnits.json`),
    ]);
  const events = eventsRaw as RawEvent[];
  const eventStories = eventStoriesRaw as RawEventStory[];
  const unitStories = unitStoriesRaw as RawUnitStories[];
  const eventStoryUnits =
    (eventStoryUnitsRaw as RawEventStoryUnit[] | null) ?? [];

  const eventById = new Map<number, RawEvent>();
  for (const ev of events) eventById.set(ev.id, ev);

  const unitsByStoryId = new Map<number, RawEventStoryUnit[]>();
  for (const u of eventStoryUnits) {
    if (!u || typeof u.eventStoryId !== "number" || !u.unit) continue;
    const list = unitsByStoryId.get(u.eventStoryId) ?? [];
    list.push(u);
    unitsByStoryId.set(u.eventStoryId, list);
  }

  // 言語ごとのカタログはその言語の master DB をそのまま使う。日本語版に
  // あって英語版にないストーリーは EN の DB 自体に存在しないので一覧に
  // 出ない。さらに、タイトルや話数が空など英語版のデータが不完全なもの
  // もここで除外し、日本語版のデータで補うことはしない。
  const out: Story[] = [];
  for (const es of eventStories) {
    const ev = eventById.get(es.eventId);
    if (!ev) continue;
    if (!ev.name || !ev.name.trim()) continue;
    const unit = resolveEventUnit({
      relations: unitsByStoryId.get(es.id) ?? [],
    });
    const episodes: Episode[] = (es.eventStoryEpisodes ?? [])
      .slice()
      .sort((a, b) => a.episodeNo - b.episodeNo)
      .filter((ep) => ep.scenarioId && ep.scenarioId.trim() && ep.title && ep.title.trim())
      .map((ep) => ({
        episodeNo: ep.episodeNo,
        label: null,
        title: ep.title,
        scenarioId: ep.scenarioId,
        imageUrl: ep.assetbundleName
          ? `${assetBase}/event_story/${es.assetbundleName}/episode_image/${ep.assetbundleName}.webp`
          : null,
      }));
    if (episodes.length === 0) continue;
    out.push({
      kind: "event",
      storyKey: `event:${es.eventId}`,
      title: ev.name,
      unit,
      unitSeq: null,
      chapterNo: null,
      assetbundleName: es.assetbundleName,
      outline: es.outline ?? null,
      startAt: typeof ev.startAt === "number" ? ev.startAt : null,
      closedAt: typeof ev.closedAt === "number" ? ev.closedAt : null,
      bannerUrl: `${assetBase}/event_story/${ev.assetbundleName}/screen_image/banner_event_story.webp`,
      episodes,
    });
  }
  // Events with no event story (in JP only the Cheerful Carnival test
  // events 166/186/224) have no episodes or outline to read, so they are
  // not emitted as stories.
  for (const us of unitStories) {
    for (const ch of us.chapters ?? []) {
      if (!ch.title || !ch.title.trim()) continue;
      const episodes: Episode[] = (ch.episodes ?? [])
        .slice()
        .sort((a, b) => a.episodeNo - b.episodeNo)
        .filter((ep) => ep.scenarioId && ep.scenarioId.trim() && ep.title && ep.title.trim())
        .map((ep) => ({
          episodeNo: ep.episodeNo,
          label: ep.episodeNoLabel ?? null,
          title: ep.title,
          scenarioId: ep.scenarioId,
          imageUrl: ep.assetbundleName
            ? `${assetBase}/story/episode_image/${ch.assetbundleName}/${ep.assetbundleName}.webp`
            : null,
        }));
      if (episodes.length === 0) continue;
      out.push({
        kind: "unit",
        storyKey: `unit:${us.unit}:${ch.chapterNo}`,
        title: ch.title,
        unit: us.unit,
        unitSeq: us.seq,
        chapterNo: ch.chapterNo,
        assetbundleName: ch.assetbundleName,
        outline: null,
        startAt: null,
        closedAt: null,
        bannerUrl: null,
        episodes,
      });
    }
  }
  return out;
}

async function getCatalog(args: {
  region: Region;
}): Promise<{ stories: Story[] }> {
  try {
    const stories = await buildRegionStories(args.region);
    return { stories };
  } catch {
    // エラー文言はページUIの一部なので常に日本語。
    throw new Error(
      "取得元からストーリー一覧を読み込めませんでした。再度お試しください。",
    );
  }
}

async function getScenario(args: {
  region: Region;
  kind: "event" | "unit";
  bundle: string;
  scenarioId: string;
}): Promise<ScenarioData> {
  const path =
    args.kind === "event"
      ? `event_story/${args.bundle}/scenario/${args.scenarioId}.asset`
      : `scenario/unitstory/${args.bundle}/${args.scenarioId}.asset`;
  const url = `${ASSET_BASE[args.region]}/${path}`;
  const [res, chara2dFull] = await Promise.all([
    fetch(url, { referrerPolicy: "no-referrer" }),
    loadCharacter2dFull(args.region),
  ]);
  if (!res.ok) {
    // エラー文言はページUIの一部なので常に日本語。日本語版の本文への
    // フォールバックはしない（英語版にない話は表示しない）。
    throw new Error("この話の本文を取得できませんでした。");
  }
  const data = (await res.json()) as {
    ScenarioId?: string;
    Snippets?: {
      Index?: number;
      Action?: number;
      ReferenceIndex?: number;
      Delay?: number;
    }[];
    TalkData?: {
      WindowDisplayName?: string;
      Body?: string;
      TalkCharacters?: { Character2dId?: number }[];
      Voices?: { VoiceId?: string; Volume?: number }[];
    }[];
    SoundData?: { Se?: string; Volume?: number }[];
  };
  const assetBase = ASSET_BASE[args.region];
  const bundleName = scenarioIdToAssetbundleName(
    data.ScenarioId ?? args.scenarioId,
  );
  const talkData = data.TalkData ?? [];

  const voiceByTalk: {
    voiceId: string | null;
    voiceUrls: string[];
    volume: number;
  }[] = talkData.map((t) => {
    const voice = t.Voices?.[0];
    // Keep the VoiceId exactly as written (some CDN files literally
    // include its trailing space); candidates add trimmed variants.
    const voiceId =
      typeof voice?.VoiceId === "string" && voice.VoiceId.length > 0
        ? voice.VoiceId
        : null;
    if (!voiceId) return { voiceId: null, voiceUrls: [], volume: 1 };
    const first2d = t.TalkCharacters?.[0]?.Character2dId;
    const row =
      typeof first2d === "number" ? chara2dFull.get(first2d) : undefined;
    const chara =
      row?.assetName && row?.unit ? `${row.assetName}_${row.unit}` : null;
    return {
      voiceId,
      voiceUrls: voiceCandidates({
        assetBase,
        bundleName,
        voiceId,
        chara,
      }),
      volume:
        typeof voice?.Volume === "number" &&
        voice.Volume > 0 &&
        voice.Volume <= 1
          ? voice.Volume
          : 1,
    };
  });

  const lineIndexByTalk = new Map<number, number>();
  const lines: ScenarioLine[] = [];
  talkData.forEach((t, talkIdx) => {
    const body = (t.Body ?? "").replace(/\r\n/g, "\n").trim();
    if (body.length === 0) return;
    const first2d = t.TalkCharacters?.[0]?.Character2dId;
    const row =
      typeof first2d === "number" ? chara2dFull.get(first2d) : undefined;
    const v = voiceByTalk[talkIdx] ?? {
      voiceId: null,
      voiceUrls: [] as string[],
      volume: 1,
    };
    lineIndexByTalk.set(talkIdx, lines.length);
    lines.push({
      speaker: (t.WindowDisplayName ?? "").trim(),
      body,
      characterId:
        row && row.characterType === "game_character"
          ? row.characterId
          : null,
      voiceId: v.voiceId,
      voiceUrls: v.voiceUrls,
    });
  });
  if (lines.length === 0) {
    throw new Error("この話の本文が見つかりませんでした。");
  }

  const timeline: TimelineItem[] = [];
  const snippets = (data.Snippets ?? [])
    .slice()
    .sort((a, b) => (a.Index ?? 0) - (b.Index ?? 0));
  for (const sn of snippets) {
    const ref = sn.ReferenceIndex;
    if (typeof ref !== "number") continue;
    const delay = typeof sn.Delay === "number" && sn.Delay > 0 ? sn.Delay : 0;
    if (sn.Action === 1) {
      const lineIndex = lineIndexByTalk.get(ref);
      if (lineIndex == null) continue;
      const v = voiceByTalk[ref] ?? {
        voiceId: null,
        voiceUrls: [] as string[],
        volume: 1,
      };
      timeline.push({
        kind: "talk",
        lineIndex,
        voiceUrls: v.voiceUrls,
        seUrls: [],
        seId: null,
        volume: v.volume,
        delay,
      });
    } else if (sn.Action === 7) {
      const sound = (data.SoundData ?? [])[ref];
      const se = (sound?.Se ?? "").trim();
      if (!se) continue;
      const urls = seCandidates(assetBase, se);
      if (urls.length === 0) continue;
      timeline.push({
        kind: "se",
        lineIndex: null,
        voiceUrls: [],
        seUrls: urls,
        seId: se,
        volume:
          typeof sound?.Volume === "number" &&
          sound.Volume > 0 &&
          sound.Volume <= 1
            ? sound.Volume
            : 1,
        delay,
      });
    }
  }
  // Assets without usable Snippets still get a talk-only timeline so
  // auto-play works from the lines themselves.
  if (timeline.length === 0) {
    lines.forEach((line, i) => {
      const talkIdx = [...lineIndexByTalk.entries()].find(
        ([, li]) => li === i,
      )?.[0];
      const v =
        talkIdx != null
          ? (voiceByTalk[talkIdx] ?? { volume: 1 })
          : { volume: 1 };
      timeline.push({
        kind: "talk",
        lineIndex: i,
        voiceUrls: line.voiceUrls,
        seUrls: [],
        seId: null,
        volume: v.volume,
        delay: 0,
      });
    });
  }
  return { lines, timeline };
}

// On GitHub Pages there is no proxy: images and audio load directly
// from their CDN URLs (CORS allows it). The functions only validate
// that the URL points at an allowed host, mirroring the old server
// allow-list, and return it unchanged.
async function getAudio(args: { url: string }): Promise<{ url: string | null }> {
  return { url: isAllowedAudioUrl(args.url) ? args.url : null };
}

async function getImage(args: { url: string }): Promise<{ url: string | null }> {
  return { url: isAllowedImageUrl(args.url) ? args.url : null };
}

// Favorites are stored in localStorage (no server / database on Pages).
function readFavorites(): string[] {
  try {
    const raw = window.localStorage.getItem(FAVORITES_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === "string")
      : [];
  } catch {
    return [];
  }
}

function writeFavorites(keys: string[]) {
  try {
    window.localStorage.setItem(FAVORITES_KEY, JSON.stringify(keys));
  } catch {
    /* ignore */
  }
}

async function listFavorites(
  _args?: Record<string, never>,
): Promise<{ favKeys: string[] }> {
  return { favKeys: readFavorites() };
}

async function toggleFavorite(args: {
  favKey: string;
  favorite: boolean;
}): Promise<{ favKey: string; favorite: boolean }> {
  const keys = new Set(readFavorites());
  if (args.favorite) keys.add(args.favKey);
  else keys.delete(args.favKey);
  writeFavorites([...keys]);
  return { favKey: args.favKey, favorite: args.favorite };
}

export const api = {
  getCatalog,
  getScenario,
  getAudio,
  getImage,
  listFavorites,
  toggleFavorite,
};

// `ApiResponse<typeof api, "getCatalog">` gives the resolved return type
// of one api method, the same shape the client used with the RPC client.
export type ApiResponse<T, K extends keyof T> =
  T[K] extends (...args: never[]) => Promise<infer R> ? R : never;
