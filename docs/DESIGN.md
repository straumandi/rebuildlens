# Design direction

The owner delegated the visual choice for this preview. RebuildLens uses warm paper surfaces and a copper accent, with a matching dark theme. A left task list leads into the explanation and direct input comparison. Native dependency links stay one tab away. The primary question is “Why did this task execute?”

The app, CLI, README banner, and matching site share concise language and a consistent palette. The website embeds the actual inspector, with its evidence source labeled. Previous-brand screenshots were removed during the RebuildLens rename. New captures must come from the running application, not edited images or mockups.

Use text and icons alongside status color, visible keyboard focus, semantic tables and headings, Ctrl/Cmd+K search, arrow-key tabs, reduced motion, bounded code regions, and Radix dialog focus handling. On mobile, preserve the comparison and move detail below; avoid page-level horizontal scrolling. Keep exports reviewable and never present sample data as live measurements.

Text never goes below 12px. Use the rem type tokens in `packages/ui/styles.css` instead of pixel sizes, and keep interactive targets at least 24×24 px. Without a stored choice, the theme follows the system preference.
