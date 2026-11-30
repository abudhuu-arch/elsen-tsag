# English (UK) copy review — strings.csv `en` column

Categories: 1 = spelling/grammar/punctuation/plural · 2 = meaning lost/wrong · 3 = unnatural phrasing/tone · 4 = glossary inconsistency · 5 = label too long.
Note: in this table the plural separator is written `\|` (escaped for Markdown); in the CSV it is a plain `|`.

## UI

| id | current en | suggested en | category | why |
|---|---|---|---|---|
| ui-202 | On weekdays | On set days | 2 | "Гарагаар" = on chosen days of the week. "Weekdays" in English means Mon–Fri, so the option reads as "Mon–Fri only". |
| ui-134 | {n} times a week | {n}× a week | 1 | No plural form: n=1 gives "1 times a week". Either split into `once a week\|{n} times a week` (if a form without {n} is allowed) or use "×", like cs. |
| ui-168 | {name} · {n} minutes done ✓ | {name} · {n} min done ✓ | 1 | No plural form: n=1 gives "1 minutes". "min" avoids the problem and matches the other timer labels. |
| ui-138 | {n} time in a row\|{n} times in a row | {n}× in a row\|{n}× in a row | 3 | "1 time in a row" is not natural English. The "×" form works for every n and matches cs. |
| ui-224 | …If you have a health condition, allergies, are pregnant or follow a special diet, talk to a doctor or dietitian. | …If you have a health condition or allergies, are pregnant or follow a special diet, talk to a doctor or dietitian. | 1 | The list is not parallel: "have … allergies" sits in the same list as "are pregnant". |
| ui-222 | A notification arrives in 5 seconds. Close the app to see it. | A test notification will arrive in 5 seconds. Close the app to see it. | 1 | Wrong tense: this is a future event. "test" makes the purpose clear. |
| ui-343 | Starting with few is the key to success. Each one starts small… | Starting with just a few is the key to success. Each one starts small… | 1 | "with few" is ungrammatical here. |
| ui-306 | Installed, it opens like an app and works without internet. | Once installed, it opens like an app and works offline. | 1 | The participle opening "Installed," reads as broken. |
| ui-307 | …Without installing, Safari may delete data of sites you haven't opened for 7 days, so please install. | …If you don't install it, Safari may delete data from sites you haven't visited for 7 days, so we strongly recommend installing. | 3 | "data of sites" and "opened" a site are literal translations. "so please install" is abrupt. |
| ui-175 | Day ends in <b>{t}</b> · {p}% has run | Day ends in <b>{t}</b> · {p}% of the sand has run | 3 | "{p}% has run" has no subject and is unclear. Shorter option: "{p}% gone". |
| ui-132 | 💧 Today's water is done | 💧 Water goal reached for today | 3 | "water is done" is not idiomatic. |
| ui-226 | Allow notifications to hear when a timer ends or a reminder is due. | Allow notifications so you know when a timer ends or a reminder is due. | 3 | Notifications are seen, not only heard. "to hear when" is awkward. |
| ui-250 | Needs care | Needs attention | 3 | The idiom is "needs attention". "Needs care" sounds medical. |
| ui-256 | {n} now | current {n} | 3 | Stats tile next to "longest {n}" (ui-257). "current" is the standard pair for "longest". |
| ui-47 | For how many | Number of people | 3 | This fragment is the label of a number field. Shorter option: "Servings". |
| ui-37 | More | More stats | 3 | This is the heading of the "other metrics" section. "More" on its own looks like a button or link. |
| ui-142 | Change to the full version: {name} | Mark as done in full: {name} | 3 | mn = "correct to done in full". "Change to the full version" sounds like an app upgrade. |
| ui-76 | …Reminders missed while it was closed are marked in red next time… | …Reminders missed while it was closed are shown in red when you next open it… | 3 | "next time" is vague. The mn says "when you open it next". |
| ui-103 | e.g. beef 1 kg | e.g. 1 kg beef | 3 | English puts the quantity before the noun. |
| ui-287 | Extra wishes can't be fully handled offline. Swap any dish that doesn't suit you. | Extra requests can't be fully taken into account offline. Swap any dish that doesn't suit you. | 3 | "wishes … handled" is a literal translation. |
| ui-463 | Make vegetables half of your plate | Fill half your plate with vegetables | 3 | Literal phrasing. The suggestion is the standard wording and matches lesson-62. |
| ui-401 | Rice milk soup | Milk soup with rice | 2 | "Rice milk" is a plant-based drink. The dish is milk soup with rice. |
| ui-482 | Month in words | Month in review | 4 | тойм = "review" in the glossary (Day review → Month in review). "in words" is unclear. |
| ui-242 | Full days | All-done days | 4 | The glossary uses "full" for the opposite of the smallest version, so here it suggests "days done in the full version". These tiles count days with every habit done. "Perfect days" also works. |
| (many) ui-114, ui-195, ui-304, ui-305, ui-307–309, ui-347 vs ui-155, ui-483–486 | mix of straight "…" and curly “…” quotes | use one style throughout (UK: ‘…’ or “…”) | 1 | Quote marks are inconsistent across the UI. |

## Library, challenges, lessons

| id | current en | suggested en | category | why |
|---|---|---|---|---|
| habit-bn / lesson-277 | Lights out by 11 pm / No coffee after 2 p.m. | Lights out by 23:00 / No coffee after 14:00 (or "11 pm" / "2 pm" in both) | 1 | Inconsistent time format: "pm" vs "p.m.". The rest of the UI uses 24-hour time (ui-155 "18:30"). |
| habit-mj | Write a journal | Write in your journal | 3 | "Write a journal" means authoring a whole one. The suggestion is the daily-habit wording. |
| habit-mq | Puzzle or chess | Puzzles or chess | 1 | A habit name for an activity needs the plural or "Do a puzzle". |
| chal-gr-d11 | Message a friend telling them why you value them. | Message a friend to tell them why you value them. | 1 | Purpose needs "to"; "telling" is ungrammatical here. |
| chal-sv-d12 | Set up an automatic transfer from salary to savings. | Set up an automatic transfer from your salary to savings. | 1 | Missing determiner. |
| lesson-108 | Agree in advance on the minimum version for hard days. | Decide in advance on the smallest version for hard days. | 4 | The mn quotes the fixed term «хамгийн бага хувилбар» = "smallest version". "Agree" with whom? Use "Decide". |
| lesson-4 | …Your body went all night without. | …Your body went all night without water. | 1 | The sentence is incomplete. |
| lesson-143 | Reviewing before sleep helps memory hold on to it. | Review what you learned before sleep: it sticks better. | 1 | "it" has nothing to refer to. |
| lesson-145 | Every 20 minutes, look 6 metres away for 20 seconds. Your eyes rest. | Every 20 minutes, look at something 6 metres away for 20 seconds. It rests your eyes. | 1 | "look 6 metres away" is ungrammatical. "Your eyes rest." is a literal translation. |
| lesson-224 | A good book is the best friend. | A good book is the best of friends. | 1 | Wrong article: "the best friend" means one specific friend. |
| lesson-83 | Write a letter to yourself a month from now: what do you hope has changed? | Write a letter to open in a month: what do you hope will have changed? | 2 | As written, you write the letter a month from now. The meaning is a letter to your future self. Tense fixed. |
| lesson-283 | Call your habit something you want to do, not something you must do. | Say "I want to", not "I have to", about your habit. | 2 | mn/cs: name it "I want" rather than "must". The English reads as "give your habit a name". |
| lesson-12 | Drink water, not soda. The best sugar-free drink is water. | Drink water, not fizzy drinks. The best sugar-free drink is water. | 3 | "soda" is US English. UK target. |
| lesson-14 | A good person shows in childhood, a good horse in the foal. | A good person shows it as a child, a good horse as a foal. | 3 | "shows in the foal" is unidiomatic. The proverb can stay poetic but should be grammatical. |
| lesson-116 | See yourself through the eyes of growth, not of others. | Measure yourself by your growth, not by others' eyes. | 3 | "eyes of growth" is a literal translation and hard to parse. |
| lesson-126 | …Get through it and the road gets lighter. | …Get through it and the road gets easier. | 3 | A road gets easier, not lighter (literal хөнгөрнө). |
| lesson-160 | Progress in a language comes in steps, not a line. If it feels stuck, keep going. | Language progress comes in steps, not in a straight line. If you feel stuck, keep going. | 3 | "not a line" is incomplete. "it feels stuck" is awkward. |
| lesson-262 | The early bird gets further. | The early bird flies furthest. | 3 | A blend of the English idiom ("catches the worm") and the mn ("flies far"), and it reads as an error. Use the literal saying, or "The early bird catches the worm". |
| lesson-274 | Tell someone your goal. Keeping a promise is easier. | Tell someone your goal. A promise made out loud is easier to keep. | 3 | The second sentence doesn't connect to the first. |
| lesson-301 | A coin saved is a coin earned. | A penny saved is a penny earned. | 3 | The established English proverb is "penny". |
| lesson-333 | For those who make the effort, things grow green. | Effort makes things flourish. | 3 | "grow green" is a literal image (cs uses its own idiom). Poetic option: "Those who try will see their efforts bloom." |
