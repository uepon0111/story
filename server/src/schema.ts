import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

// The story catalog and dialogue text are fetched live from the source
// (master DB mirror + scenario asset CDN) on every page open; nothing about
// them is stored server-side. The only persisted user data is favorites,
// keyed by storyKey (shared across JP/EN since story ids align).
export const favorites = sqliteTable("favorites", {
  favKey: text("fav_key").primaryKey(),
  createdAt: integer("created_at").notNull(),
});
