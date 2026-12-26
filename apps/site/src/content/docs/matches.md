---
title: Matches and AI matches
description: "How Lithium works out what each file is, and how to fix the titles it gets wrong or can't find."
group: Looking after the library
order: 1
---

When Lithium finds a new file, it reads the title and year (or the season and episode) from its name, looks it up in online catalogs, and picks the entry that fits best. That pick is the **match**. The match brings the poster, the summary, the cast and the rest.

Movies come from TMDB, shows from TVmaze, and music from MusicBrainz. Most files match on their own; a few have names too messy to read, or look like another title.

## The Matches page

In your server's **Settings**, open **Matches**. It lists every title that needs a look:

- **Not matched**: nothing was found for the file's name.
- **Matched with doubts**: Lithium picked something, but it isn't sure. The reason is written under the title.

For each title you can:

- choose **Looks right** to keep the match;
- choose **Use …** when Lithium offers a better guess;
- choose **Fix match** to search for the right one yourself.

To go faster, choose **Fix one by one**: each title opens in turn, Enter chooses a result and Shift+Enter skips.

## Fixing a wrong match

On any title page, open the **⋯** menu and choose **Fix match…**. Type the title, and the year if you know it, then choose the right result. You can also type the catalog's id for the title.

Lithium also checks itself. **Look for wrong matches** on the Matches page compares each automatic match with the catalog's other results. Clearly wrong ones are added to the list. Nothing is changed until you decide.

If no catalog has it, [describe it yourself](/docs/import-media/) when you import it, or choose **Edit info…** in the **⋯** menu.

## AI matches

Some file names nothing can read. If you add an AI model, Lithium can ask it for a cleaner title and year. Then it searches the catalogs again and decides with its usual rules. The model suggests what to search; the catalogs still decide.

- A clear result is matched.
- A doubtful one waits in Matches, marked "Found by AI".

AI help is off until you choose a model. On the Matches page, in **Match with AI**, choose the model. New titles that don't match get its help as they're added. To try again on titles that are already unmatched, choose **Match … with AI**.

Every title a model matched is listed in **Settings → AI matches**, the surest first, with how sure the model said it was. Use **Validate the sure ones** to accept every match above a level you choose, such as 90%. Check the others with **Looks right** or **Fix match**.

## Adding an AI model

Open **Settings → AI models** and choose **Add a model**. Pick the **Service**: Anthropic Claude, OpenAI, Google Gemini, Mistral, OpenRouter, Azure OpenAI, or Ollama and LM Studio running on your own network. Paste the service's API key, choose the model, and save. **Test** checks that it answers.

Or download one that the server runs itself, in **Run on this server**: the list shows each model's size and the memory it needs, and **Use for matching** makes it the one Matches asks. It costs nothing and nothing leaves the server, but it needs memory, and it's slower than a service without a strong graphics card. See [local AI models](/docs/configuration/#local-ai-models).

What the model sees: the kind of title, the library's name, the file name and its last two folders, and what Lithium already read from the name. Nothing else from your library. A model on your own network keeps even that at home.

What it costs: each model shows what it spent this month and in all. Prices are filled in for Claude's models. For other services, enter the price per million tokens from their price list, or leave it empty to count tokens only. Models on your network cost nothing.

## Posters and info

**Settings → Posters and info** says where artwork and details come from. TV shows and music need nothing from you. Movie posters need a free TMDB key: follow **Get one from TMDB**, then paste it and choose **Save key**. The key also brings age ratings, which kids profiles rely on, and it brings movies to Discover, the calendar and search in every app signed in to your server, with no key to add in the app.

Under **Extra sources**, OMDb adds IMDb, Rotten Tomatoes and Metacritic scores, and TheTVDB adds cast and age ratings for shows. You can also set the **Language for movie info**.

## Scores

Every movie and show shows its scores on its page: TMDB's, and with an OMDb key, IMDb's, Rotten Tomatoes' and Metacritic's.

- **Filling them in.** Once you save an OMDb key, Lithium asks OMDb for every movie and show in the background, then again every 90 days, since scores move. The free key allows 1,000 titles a day: when the day's limit is reached, Lithium waits and goes on the next day. The **Scores (OMDb)** card says how far it got, like "1,240 of 3,124 titles scored", and when it resumes. A new key starts over.
- **Scores from your files.** A score in a title's NFO file stays, and a refresh never erases the scores already there.
- **Titles you don't have yet.** In Discover and requests, a movie or show page asks your server for its scores. Your server keeps them for 30 days, so browsing doesn't use up the daily limit.
- **How they look.** **Settings → Appearance → Ratings** shows them as small icons, or as names with **Rating icons** off. These icons are drawn for Lithium, not the providers' logos.
- **Sorting.** In a movie or show library, sort by **Rating** or by **Rotten Tomatoes**, and press **Fresh only** to keep titles at 60% or more. **Sort by rating uses**, in the same Appearance card, picks the score **Rating** sorts by: the best score, or TMDB, IMDb, Rotten Tomatoes or Metacritic. Titles without that score come last. These settings are kept on each device.

## Common questions

**Why are my movies unmatched?**
Without a TMDB key, Lithium can't look movies up. Add one in Posters and info.

**Does the AI change my files or my info?**
No. It only suggests what to search. Lithium checks the catalogs and makes the match itself.

**Do I need an AI model?**
No. It only helps with names nothing else can read. You can fix those by hand on the Matches page.
