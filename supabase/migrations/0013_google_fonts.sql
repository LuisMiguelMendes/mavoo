-- Store a curated Google Fonts family for eligible restaurant themes.
-- The allowlist is mirrored in src/lib/google-fonts.ts; no arbitrary CSS or
-- stylesheet URL is accepted from API clients.
alter table public.restaurant_themes
  add column if not exists google_font text;

do $migration$
begin
  if not exists (
    select 1
      from pg_catalog.pg_constraint
     where conrelid = 'public.restaurant_themes'::regclass
       and conname = 'restaurant_themes_google_font_check'
  ) then
    alter table public.restaurant_themes
      add constraint restaurant_themes_google_font_check
      check (
        google_font is null
        or google_font in (
          'DM Sans', 'Lato', 'Lora', 'Merriweather', 'Montserrat',
          'Nunito Sans', 'Open Sans', 'Oswald', 'Playfair Display',
          'Poppins', 'Roboto', 'Source Sans 3'
        )
      );
  end if;
end
$migration$;
