import { defineAction, z, type ActionsModule } from "@hatch/space-sdk";
import { eq } from "drizzle-orm";
import * as schema from "./schema";

// ---------------------------------------------------------------------------
// Live-fetch design (no server-side catalog cache, no scheduled refresh):
// every getCatalog / getScenario call fetches straight from the source.
//  - Catalog metadata: Sekai master DB mirror on GitHub Pages
//      JP: https://sekai-world.github.io/sekai-master-db-diff/
//      EN: https://sekai-world.github.io/sekai-master-db-en-diff/
//  - Dialogue text: scenario assets on the sekai.best storage CDN
//      JP: https://storage.sekai.best/sekai-jp-assets/
//      EN: https://storage.sekai.best/sekai-en-assets/
//      event: event_story/{bundle}/scenario/{scenarioId}.asset
//      unit:  scenario/unitstory/{chapterBundle}/{scenarioId}.asset
// Only favorites are persisted (ctx.db).
// ---------------------------------------------------------------------------

const REGIONS = ["jp", "en"] as const;
type Region = (typeof REGIONS)[number];

const MASTER_BASE: Record<Region, string> = {
  jp: "https://sekai-world.github.io/sekai-master-db-diff",
  en: "https://sekai-world.github.io/sekai-master-db-en-diff",
};
const ASSET_BASE: Record<Region, string> = {
  jp: "https://storage.sekai.best/sekai-jp-assets",
  en: "https://storage.sekai.best/sekai-en-assets",
};

const regionSchema = z.enum(["jp", "en"]);
const kindSchema = z.enum(["event", "unit"]);

const episodeSchema = z.object({
  episodeNo: z.number(),
  label: z.string().nullable(),
  title: z.string(),
  scenarioId: z.string(),
  imageUrl: z.string().nullable(),
});
type Episode = z.infer<typeof episodeSchema>;

const storySchema = z.object({
  kind: kindSchema,
  storyKey: z.string(),
  title: z.string(),
  // Single unit for the story (see resolveEventUnit below): the unit
  // whose eventStoryUnitRelation is "main" in eventStoryUnits.json; a
  // story with no main falls back to its single distinct non-"none" sub
  // unit, otherwise the literal "mixed". Unit stories use their own unit
  // code. Null is kept for schema compatibility but events no longer
  // produce it.
  unit: z.string().nullable(),
  unitSeq: z.number().nullable(),
  chapterNo: z.number().nullable(),
  assetbundleName: z.string(),
  outline: z.string().nullable(),
  startAt: z.number().nullable(),
  closedAt: z.number().nullable(),
  bannerUrl: z.string().nullable(),
  episodes: z.array(episodeSchema),
});
type Story = z.infer<typeof storySchema>;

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

// Full character2d rows by id. `characterId` (1-26) is only meaningful for
// game_character rows (mob / sub rows reuse the numbers), while
// assetName/unit are needed to build part-voice fallback paths for any row.
async function loadCharacter2dFull(
  region: Region,
): Promise<Map<number, RawCharacter2d>> {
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
//    asks getAudio for each until one resolves, and a line whose
//    candidates all fail is silently skipped.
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
  const secondary = primary === "se_pack00001" ? "se_pack00001_b" : "se_pack00001";
  return [
    `${assetBase}/sound/scenario/se/${primary}/${se}.mp3`,
    `${assetBase}/sound/scenario/se/${secondary}/${se}.mp3`,
  ];
}

// ---------------------------------------------------------------------------
// Image proxying: the artifact's sandboxed webview cannot reliably load the
// asset CDN / GitHub raw URLs directly (the <img> requests fail and the UI
// falls back to placeholders), while server-side fetches work. So every
// remote image the client renders (event banners at
// event_story/{assetbundleName}/screen_image/banner_event_story.webp,
// episode images, character icons) is fetched once by the server, cached in
// blob storage, and served back as a same-origin blob URL.
// ---------------------------------------------------------------------------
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

async function imageBlobKey(url: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(url),
  );
  const hex = [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return `img/${hex}`;
}

// Audio proxying: same reasoning as images — the sandboxed webview cannot
// reliably stream the asset CDN directly, so voice/SE mp3 bytes are
// fetched server-side, cached in blob storage, and served same-origin.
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

async function audioBlobKey(url: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(url),
  );
  const hex = [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return `aud/${hex}`;
}

async function fetchJson(url: string): Promise<unknown> {
  const res = await fetch(url, { headers: { accept: "application/json" } });
  if (!res.ok) {
    throw new Error(`fetch failed (${res.status}): ${url}`);
  }
  return (await res.json()) as unknown;
}

// Optional master-DB files: if one fails, unit resolution degrades to the
// next fallback instead of failing the whole catalog.
async function fetchJsonOptional(url: string): Promise<unknown | null> {
  try {
    return await fetchJson(url);
  } catch {
    return null;
  }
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
  const eventStoryUnits = (eventStoryUnitsRaw as RawEventStoryUnit[] | null) ?? [];

  const eventById = new Map<number, RawEvent>();
  for (const ev of events) eventById.set(ev.id, ev);

  const unitsByStoryId = new Map<number, RawEventStoryUnit[]>();
  for (const u of eventStoryUnits) {
    if (!u || typeof u.eventStoryId !== "number" || !u.unit) continue;
    const list = unitsByStoryId.get(u.eventStoryId) ?? [];
    list.push(u);
    unitsByStoryId.set(u.eventStoryId, list);
  }

  const out: Story[] = [];
  for (const es of eventStories) {
    const ev = eventById.get(es.eventId);
    if (!ev) continue;
    const unit = resolveEventUnit({
      relations: unitsByStoryId.get(es.id) ?? [],
    });
    const episodes: Episode[] = (es.eventStoryEpisodes ?? [])
      .slice()
      .sort((a, b) => a.episodeNo - b.episodeNo)
      .map((ep) => ({
        episodeNo: ep.episodeNo,
        label: null,
        title: ep.title,
        scenarioId: ep.scenarioId,
        imageUrl: ep.assetbundleName
          ? `${assetBase}/event_story/${es.assetbundleName}/episode_image/${ep.assetbundleName}.webp`
          : null,
      }));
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
      const episodes: Episode[] = (ch.episodes ?? [])
        .slice()
        .sort((a, b) => a.episodeNo - b.episodeNo)
        .map((ep) => ({
          episodeNo: ep.episodeNo,
          label: ep.episodeNoLabel ?? null,
          title: ep.title,
          scenarioId: ep.scenarioId,
          imageUrl: ep.assetbundleName
            ? `${assetBase}/story/episode_image/${ch.assetbundleName}/${ep.assetbundleName}.webp`
            : null,
        }));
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

export const Actions = {
  getCatalog: defineAction({
    description:
      "Fetches the story catalog (event stories and unit stories) live from the master DB mirror for one region and returns the trimmed list.",
    request: z.object({ region: regionSchema }),
    response: z.object({ stories: z.array(storySchema) }),
    async handler(_ctx, args) {
      try {
        const stories = await buildRegionStories(args.region);
        return { stories };
      } catch {
        throw new Error(
          args.region === "en"
            ? "Could not load the story list from the source. Please try again."
            : "取得元からストーリー一覧を読み込めませんでした。再度お試しください。",
        );
      }
    },
  }),

  getScenario: defineAction({
    description:
      "Fetches one story episode live from the scenario asset CDN: dialogue lines (speaker, body, game character id, voice URL candidates) plus the ordered playback timeline built from Snippets (Talk voices and Sound SE entries; BGM excluded).",
    request: z.object({
      region: regionSchema,
      kind: kindSchema,
      bundle: z
        .string()
        .min(1)
        .max(120)
        .regex(/^[a-zA-Z0-9_-]+$/),
      scenarioId: z
        .string()
        .min(1)
        .max(120)
        .regex(/^[a-zA-Z0-9_-]+$/),
    }),
    response: z.object({
      lines: z.array(
        z.object({
          speaker: z.string(),
          body: z.string(),
          characterId: z.number().nullable(),
          voiceId: z.string().nullable(),
          voiceUrls: z.array(z.string()),
        }),
      ),
      timeline: z.array(
        z.object({
          kind: z.enum(["talk", "se"]),
          lineIndex: z.number().nullable(),
          voiceUrls: z.array(z.string()),
          seUrls: z.array(z.string()),
          seId: z.string().nullable(),
          volume: z.number(),
          delay: z.number(),
        }),
      ),
    }),
    async handler(_ctx, args) {
      const path =
        args.kind === "event"
          ? `event_story/${args.bundle}/scenario/${args.scenarioId}.asset`
          : `scenario/unitstory/${args.bundle}/${args.scenarioId}.asset`;
      const url = `${ASSET_BASE[args.region]}/${path}`;
      const [res, chara2dFull] = await Promise.all([
        fetch(url),
        loadCharacter2dFull(args.region),
      ]);
      if (!res.ok) {
        throw new Error(
          args.region === "en"
            ? "This episode's English text could not be loaded."
            : "この話の本文を取得できませんでした。",
        );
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

      // Voice candidates per TalkData index (shared by lines + timeline).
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

      // Display lines keep the previous behavior (TalkData order, empty
      // bodies dropped); remember where each TalkData index landed.
      const lineIndexByTalk = new Map<number, number>();
      const lines: {
        speaker: string;
        body: string;
        characterId: number | null;
        voiceId: string | null;
        voiceUrls: string[];
      }[] = [];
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
        throw new Error(
          args.region === "en"
            ? "No dialogue text was found for this episode."
            : "この話の本文が見つかりませんでした。",
        );
      }

      // Playback timeline from Snippets, in order: Action 1 = Talk
      // (voice of TalkData[ReferenceIndex]), Action 7 = Sound
      // (Se of SoundData[ReferenceIndex]; BGM-only entries are skipped).
      type TimelineItem = {
        kind: "talk" | "se";
        lineIndex: number | null;
        voiceUrls: string[];
        seUrls: string[];
        seId: string | null;
        volume: number;
        delay: number;
      };
      const timeline: TimelineItem[] = [];
      const snippets = (data.Snippets ?? [])
        .slice()
        .sort((a, b) => (a.Index ?? 0) - (b.Index ?? 0));
      for (const sn of snippets) {
        const ref = sn.ReferenceIndex;
        if (typeof ref !== "number") continue;
        const delay =
          typeof sn.Delay === "number" && sn.Delay > 0 ? sn.Delay : 0;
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
    },
  }),

  getAudio: defineAction({
    description:
      "Fetches one voice or sound-effect mp3 from the sekai.best asset CDN server-side, caches its bytes in blob storage, and returns a same-origin URL the client can play. Returns a null URL when the source file does not exist or cannot be loaded.",
    request: z.object({ url: z.string().min(1).max(600) }),
    response: z.object({ url: z.string().nullable() }),
    async handler(ctx, args) {
      if (!isAllowedAudioUrl(args.url)) return { url: null };
      const key = await audioBlobKey(args.url);
      const existing = await ctx.blobs.head(key);
      if (!existing) {
        try {
          const res = await fetch(args.url);
          if (!res.ok) return { url: null };
          const contentType = res.headers.get("content-type") ?? "";
          if (
            !contentType.startsWith("audio/") &&
            !contentType.includes("octet-stream")
          ) {
            return { url: null };
          }
          const bytes = new Uint8Array(await res.arrayBuffer());
          if (bytes.length === 0) return { url: null };
          await ctx.blobs.put(key, bytes, {
            contentType: contentType.startsWith("audio/")
              ? contentType
              : "audio/mpeg",
          });
        } catch {
          return { url: null };
        }
      }
      return { url: await ctx.blobs.getUrl(key) };
    },
  }),

  getImage: defineAction({
    description:
      "Fetches one remote story or character image server-side, caches its bytes in blob storage, and returns a same-origin URL the client can render. Returns a null URL when the source image cannot be loaded.",
    request: z.object({ url: z.string().min(1).max(600) }),
    response: z.object({ url: z.string().nullable() }),
    async handler(ctx, args) {
      if (!isAllowedImageUrl(args.url)) return { url: null };
      const key = await imageBlobKey(args.url);
      const existing = await ctx.blobs.head(key);
      if (!existing) {
        try {
          const res = await fetch(args.url);
          if (!res.ok) return { url: null };
          const contentType = res.headers.get("content-type") ?? "";
          if (!contentType.startsWith("image/")) return { url: null };
          const bytes = new Uint8Array(await res.arrayBuffer());
          if (bytes.length === 0) return { url: null };
          await ctx.blobs.put(key, bytes, { contentType });
        } catch {
          return { url: null };
        }
      }
      return { url: await ctx.blobs.getUrl(key) };
    },
  }),

  listFavorites: defineAction({
    description: "Returns the story keys the user has marked as favorites.",
    request: z.object({}),
    response: z.object({ favKeys: z.array(z.string()) }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.favorites);
      return { favKeys: rows.map((r) => r.favKey) };
    },
  }),

  toggleFavorite: defineAction({
    description: "Adds or removes one story from the user's favorites.",
    request: z.object({
      favKey: z.string().min(1).max(120),
      favorite: z.boolean(),
    }),
    response: z.object({ favKey: z.string(), favorite: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      if (args.favorite) {
        await db
          .insert(schema.favorites)
          .values({ favKey: args.favKey, createdAt: Date.now() })
          .onConflictDoNothing();
      } else {
        await db
          .delete(schema.favorites)
          .where(eq(schema.favorites.favKey, args.favKey));
      }
      ctx.invalidateQueries();
      return { favKey: args.favKey, favorite: args.favorite };
    },
  }),
} satisfies ActionsModule;
