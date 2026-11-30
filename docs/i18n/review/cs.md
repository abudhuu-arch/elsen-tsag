# Czech (cs) review — strings.csv

Categories: 1 = spelling/grammar/plural, 2 = meaning, 3 = unnatural phrasing / register ("vy"), 4 = glossary terminology, 5 = too long.

## UI

| id | current cs | suggested cs | category | why |
|---|---|---|---|---|
| ui-153 | Kdy a kde to uděláte: {name} | Kdy a kde to uděláš: {name} | 3 | "vy" form; app uses "ty" |
| ui-154 | Kdy a kde to uděláte? | Kdy a kde to uděláš? | 3 | "vy" form; app uses "ty" |
| ui-222 | Upozornění přijde za 5 sekund. Zavřete aplikaci a uvidíte ho. | Upozornění přijde za 5 sekund. Zavři aplikaci a uvidíš ho. | 3 | "vy" form; app uses "ty" |
| ui-168 | {name} · {n} minut hotovo ✓ | {name} · {n} min hotovo ✓ | 1 | Not a plural string; "2 minut", "3 minut" is wrong (and 2 min is a common value). The abbreviation works for every n |
| ui-286 | Pro {n} osoby: vynásob suroviny {n}× | Počet osob {n}: vynásob suroviny {n}× | 1 | "osoby" only fits 2–4; "Pro 5 osoby" is wrong. The string has no plural forms |
| ui-165 | {a} celé, {b} za 2 min | {a}× celé, {b}× 2min verze | 2 | "za 2 min" means "in 2 minutes" (future), not "as the 2-minute version" |
| ui-339 | Přesýpací hodiny ti pomohou každý den se naučit něco nového a udělat z toho návyk. … | Přesýpací hodiny ti pomohou naučit se každý den něco nového a udělat z toho návyk. … | 1 | Wrong position for the clitic "se" ("každý den se naučit") |
| ui-235 | {n} připomínka propásnuta\|{n} připomínky propásnuty\|{n} připomínek propásnuto | {n} zmeškaná připomínka\|{n} zmeškané připomínky\|{n} zmeškaných připomínek | 3 | "propásnout" is slangy, and ui-76 already uses "Zmeškané" for the same thing |
| ui-268 | <b>{n}</b> den vše splněno\|<b>{n}</b> dny vše splněno\|<b>{n}</b> dní vše splněno | Vše splněno: <b>{n}</b> den\|Vše splněno: <b>{n}</b> dny\|Vše splněno: <b>{n}</b> dní | 3 | "1 den vše splněno" is ungrammatical (no link between the count and the clause) |
| ui-173 | <b>{n}</b> den v řadě vše splněno\|… | Vše splněno <b>{n}</b> den v řadě\|Vše splněno <b>{n}</b> dny v řadě\|Vše splněno <b>{n}</b> dní v řadě | 3 | Same problem as ui-268 |
| ui-275 | Plnění tento týden: {p} %. {n} den vše splněno.\|… dny vše splněno.\|… dní vše splněno. | Plnění tento týden: {p} %. Vše splněno: {n} den.\|Plnění tento týden: {p} %. Vše splněno: {n} dny.\|Plnění tento týden: {p} %. Vše splněno: {n} dní. | 3 | Same problem as ui-268 |
| ui-118 | Dnes odpočívat: {name}. Tento měsíc zbývá {n}, řada se nepřeruší. | Dnes odpočinek: {name}. Tento měsíc zbývá {n}, řada se nepřeruší. | 3 | A bare infinitive "Dnes odpočívat" reads like a fragment; a noun works better as a label/toast |
| ui-202 | Ve dnech | Vybrané dny | 3 | "Ve dnech" is an unfinished phrase (in which days?); the option means "on selected weekdays" |
| ui-104 | Navíc: co nejíš, co máš rád apod. | Navíc: co nejíš, co máš rád(a) apod. | 3 | Elsewhere the UI is gender-neutral, e.g. "Usnul(a)", "Otevřel(a) jsi" |
| ui-280 | Zdravé jídlo, které máš rád | Zdravé jídlo, které máš rád(a) | 3 | Same gender-neutral point as ui-104 |
| ui-254 | Klepni na den pro podrobnosti | Klepnutím na den zobrazíš podrobnosti | 3 | "pro podrobnosti" is a calque of "for details" |
| ui-183 | km, strany… | km, stránky… | 4 | Pages are "stránka" everywhere else (ui-163 "stránku", lesson-67) |
| ui-444 | Most 3×12 | Hýžďový most 3×12 | 2 | "Most" on its own is unclear; the Czech fitness term is "hýžďový most" |

## Lessons, library, challenges

| id | current cs | suggested cs | category | why |
|---|---|---|---|---|
| habit-bn | Spát do 23:00 | Spát nejpozději ve 23:00 | 2 | "Spát do 23:00" means "sleep until 11 pm", the opposite of the meaning |
| chal-mn-tpl | Zbav se dnes {n} nepotřebných věcí | Zbav se dnes nepotřebných věcí: {n} | 1 | {n} goes 1–30 with no plural handling (chalText does a plain replace), so day 1 shows "1 nepotřebných věcí" |
| lesson-71 | Napiš si, co tě trápí. Hlava se uleví. | Napiš si, co tě trápí. Hlavě se uleví. | 1 | "ulevit se" is impersonal and takes the dative; "Hlava se uleví" is ungrammatical |
| lesson-126 | První týden je nejtěžší. Když ho zvládneš, cesta se uleví. | První týden je nejtěžší. Když ho zvládneš, dál už to půjde snáz. | 1 | Same misuse of "ulevit se" |
| lesson-336 | Končí práci včas a chraň svůj odpočinek. | Konči s prací včas a chraň svůj odpočinek. | 1 | "Končí" is 3rd person, not the imperative; also "končit s prací" |
| lesson-278 | Přečti dítěti před spaním. | Čti dítěti před spaním. | 1 | Perfective "přečti" needs an object; imperfective "čti" works without one |
| lesson-218 | Dělej si poznámky rukou. Psaní pomáhá zapamatovat. | Dělej si poznámky rukou. Psaní pomáhá si věci zapamatovat. | 1 | "zapamatovat" needs "si" and an object |
| lesson-5 | Hluboké dýchání: nádech na 4, zadržet na 4, výdech na 6. | Hluboké dýchání: nádech na 4, zadržení na 4, výdech na 6. | 1 | List mixes nouns and an infinitive |
| lesson-148 | Na hudební nástroj není nikdy pozdě. | Naučit se hrát na hudební nástroj není nikdy pozdě. | 2 | The verb is missing, so the meaning (learning an instrument) is lost |
| lesson-66 | Kdo pracuje, ten má na talíři. | Kdo pracuje, má co jíst. | 3 | "má na talíři" sounds unfinished (has what on the plate?) |
| lesson-349 | Uvařte spolu jako rodina. | Uvařte si jídlo společně celá rodina. | 3 | "jako rodina" is a calque of "as a family" |
| lesson-118 | Dobrá slova přinášejí dobrý osud. | Dobrá slova přinášejí štěstí. | 3 | "přinášet dobrý osud" is not idiomatic Czech |
| lesson-83 | Napiš dopis sobě za měsíc: co doufáš, že se změní? | Napiš dopis sobě, který si přečteš za měsíc: co doufáš, že se změní? | 2 | "sobě za měsíc" is unclear; it reads as "write it in a month" |
| lesson-127 | Nejčastějších 1000 slov tvoří asi 80 % běžné řeči. | Nejčastějších 1 000 slov tvoří asi 80 % běžné řeči. | 1 | Czech number formatting; lesson-29 already writes "7 000–8 000" |
| lesson-145 | Každých 20 minut se 20 sekund dívej do dálky. Oči si odpočinou. | Každých 20 minut se 20 sekund dívej do dálky (aspoň 6 m). Oči si odpočinou. | 2 | The concrete 6 m distance from the source is dropped |
| lesson-10 | … Jednou je nehoda, podruhé začátek nového zvyku. | … Jednou je nehoda, podruhé začátek nového návyku. | 4 | Glossary: "návyk", not "zvyk" |
| lesson-91 | Chceš-li se zbavit zvyku, dej na jeho místo nový. | Chceš-li se zbavit zlozvyku, dej na jeho místo nový návyk. | 4 | Glossary "návyk"; "zlozvyk" also makes "old (bad) habit" clear |
| lesson-76 | V unavený den udělej aspoň nejmenší verzi. Řetěz zůstane celý. | V unavený den udělej aspoň nejmenší verzi. Řada se nepřeruší. | 4 | Glossary: streak = "řada"; the UI says "řada se nepřeruší" |
| lesson-108 | Dohodni se předem na minimální verzi pro těžké dny. | Dohodni se předem na nejmenší verzi pro těžké dny. | 4 | Glossary: "nejmenší verze" |
| chal-sq-rest | Den volna: 5 minut se protahuj | Den odpočinku: 5 minut se protahuj | 4 | Glossary: rest day = "den odpočinku" |
| habit-cw | Jedna chvíle vědomě | Chvíle všímavosti | 3 | "Jedna chvíle vědomě" has a noun with no verb and is not natural |
| habit-fh | Pomoct s domácností | Pomoct s domácími pracemi | 3 | "pomoct s domácností" is vague and unidiomatic; housework = "domácí práce" |
| lesson-163, lesson-303, lesson-325, lesson-339, lesson-349, lesson-363, chal-sv-d27 | Mluvte / Zaveďte si / Rozdělte si / Prohlédněte si / Uvařte / Jděte / Promluvte si … | e.g. "Mluv v rodině otevřeně o penězích", "Zaveď v rodině jednu týdenní tradici…" | 3 | Plural imperatives (meant as "you and your family") can read as formal "vy". Use singular "ty" with "v rodině / s rodinou" if strict consistency is wanted (low priority) |

## General note (not counted as separate findings)

Lessons and challenges use masculine forms only (vděčný, naučil, dokázal, zvládl, unavený, rád …), while the UI uses "(a)". That is acceptable in short tips, but it is inconsistent with the UI. If you want it neutral, the main spots are lesson-30, 109, 115, 117, 135, 141, 154, 201, 225, 256, 267, 319, 323, 328, 335, 350, 351, chal-gr-d9/10/14/16/23/24/25/28, chal-sv-d21/22.
