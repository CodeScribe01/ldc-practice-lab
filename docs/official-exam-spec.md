# Official examination specification (as verified)

This application is an independent practice tool. It is **not affiliated with, endorsed by, or connected to** the Rajasthan Staff Selection Board (RSSB / RSMSSB).

All exam rules implemented in the app are taken from the documents below and are stored as data in the
exam-cycle configuration (`content/exam-cycles/rssb-ldc-2026-phase2.json`), not hard-coded in UI components.
Where a rule is not stated in an official document, the configuration marks it `"verified": false` and the UI says so.

## Sources

| # | Document | Where | Notes |
|---|----------|-------|-------|
| S1 | RSSB directions for LDC Grade-II / Junior Assistant Combined Direct Recruitment Exam 2026, Phase-II (Typing Speed & Efficiency Test). Ref. प.8(163)RSSB/प.आ/लि.ग्रे.II/कनि.सहा.स.सी.भ.परीक्षा/2026, RajKaj Ref. 25159618, digitally signed 22-10-2026 | https://rssb.rajasthan.gov.in/storage/news_item/1792682309.pdf | Hindi text is set in a legacy Kruti/DevLys-style font; it was decoded with the app's legacy→Unicode converter and checked against the page images. |
| S2 | RSSB directions for the Phase-II Mock Test, RajKaj Ref. 25710085, signed 03-12-2026 | https://rssb.rajasthan.gov.in/storage/news_item/1796300943.pdf | Image-only PDF; read from the page image. |
| S3 | Official mock portal | https://k43sn34s.rtq3.in/ | Offers "Download Devlys_010 font" and an "Exam Flow / Sample Efficiency Paper" PDF. |
| S4 | "Sample Questions for Computer Efficiency Test" (Hindi Word / English Excel), linked from S3 | https://k43sn34s.rtq3.in/Files/ExamFlow_Effi_Sample_Paper.pdf | Watermarked "SAMPLE QUESTION PAPER". |

## Paper structure (S1, para 3)

| Paper | Subject | Time | Max marks | Minimum qualifying marks |
|------:|---------|-----:|----------:|-------------------------:|
| 1 | Hindi typing speed test (हिन्दी टंकण गति परीक्षण) | 10 min | 25 | 9 |
| 2 | English typing speed test | 10 min | 25 | 9 |
| 3 | Hindi efficiency test (MS Word 2013) | 10 min | 25 | 9 |
| 4 | English efficiency test (MS Excel 2013) | 10 min | 25 | 9 |

* Note under the table: SC/ST candidates get relaxation **"up to 5 percent"** (5 प्रतिशत तक शिथिलीकरण) in the minimum marks of every paper of every phase. The notice does not state the exact relaxed threshold, so the app stores relaxation as configuration, applies it only if the candidate opts in from their profile, and labels the relaxed threshold as an interpretation.
* "Other directions" para 1: the candidate must take all four papers and obtain the minimum qualifying marks in each, otherwise they fail. There is no aggregate compensation.

## Speed (typing) test (S1, section क)

* Each language part: 25 marks, 10 minutes. The passage is shown on screen as a paragraph.
* English passage: 500 words, **0.05 marks per correct word**. Hindi passage: 400 words, **0.0625 marks per correct word**.
* Marks are not given for the following errors (list is verbatim in meaning):
  1. wrong characters, words or numbers;
  2. omitted characters, words or numbers;
  3. repeated characters, words, numbers or lines;
  4. punctuation not used exactly as in the passage;
  5. errors in word spacing;
  6. English: capital/small letters not used exactly as in the passage;
  7. Hindi: matras not used exactly as in the passage;
  8. unnecessary repeated matra keystrokes that are **not visible on screen but the computer marks wrong**, e.g. `केवल` typed as `dsoy` is correct but `dsssssoy` (looks the same) is wrong;
  9. characters not typed the proper way, e.g. `प` typed as `i` is correct but `Ik` (प् + ा, looks the same) is wrong.

  Items 8–9 show that **comparison is on the exact DevLys keystroke string**, not on the rendered glyphs. The app's evaluator therefore compares the raw DevLys-encoded text.
* Hindi typing uses the **"Standard" keyboard and the DevLys 010 font**; English uses the prevalent font (S2/S3: Calibri). Font cannot be changed (S1 login-screen guidelines; S3).
* The keyboard illustration in S1 is "only illustrative; check against DevLys 010 — some keys may differ". The app's on-screen keyboard is generated from the DevLys 010 mapping, not copied from the picture.
* Backspace (para 10): a wrong word can be corrected with Back-Space until Enter/Space-Bar is used to move to the next word; after that Back-Space does not work.
* Do not use Alt and Control keys (para 9). Do not use any shortcut key (para 12). Mouse may be used when needed (para 13).
* Login-screen guidelines (S1 screenshot): "No formatting or any type of line spacing is required in the speed test"; "Notified font is already selected by software, so font change is not allowed in speed test"; "The clock has been set to the server time".
* Once a test starts it stops only after the full time (para 5) — **there is no early submission** in the exam simulation.

## Efficiency test (S1, section ख)

* Hindi efficiency in **MS Word 2013**, English efficiency in **MS Excel 2013**, with questions on paragraphs and tables, e.g. *Paragraph formatting, Paging, Header, Footer, Font, Background, Table Border, Spacing, Word replace, Cell Formatting, Alignment etc.*; typing of data/words, calculation and formatting may be required.
* The efficiency question paper is handed to the candidate separately (printed) at exam time. **15 separate questions** for each language. Each part 25 marks, 10 minutes.
* All keys work **except** Cut-Copy-Paste, right mouse click, Select All and all function keys. **Ctrl+Z** may be used to undo own mistakes. Back-Space may be used as needed (para 11).
* Each correct task is marked according to the marks shown on the question paper.
* Do not perform any formatting or editing other than what is specifically asked, otherwise no marks are given for the work done.
* The paragraph/table/text material is already on screen by default. **If the pre-typed content of a paragraph or table is changed or deleted beyond what the question asks, no marks are given for any correct task done on that changed paragraph or table.**
* After the exam the candidate signs the certificate on the question paper and returns it to the invigilator (not simulated).

## Exam workflow (S1 screenshots)

1. Login (User Id, Password, "I Agree below Terms and Conditions", Peripheral Check).
2. Optional **Practice Test / अभ्यास परीक्षण** with "Skip Practice Test" and a language selector.
3. Hindi Speed Test → **Hindi Typed Content Preview** ("Here editing is not permitted", about 1 minute remaining) → **Confirmation**: "Please enter your password and confirm your typed content".
4. English Speed Test → preview → confirmation (same pattern).
5. Hindi Efficiency Test (Word 2013, "Remaining Time" in the title bar) → **Hindi Efficiency Test Confirmation Screen** ("Please enter your password and confirm your work. Note: Here editing is not permitted.", about 1 minute).
6. English Efficiency Test (Excel 2013) → **English Efficiency Confirmation Screen**.
7. **Final Uploading Screen**: "Your Files Uploaded Successfully" with ticks for the four tests.

Not stated anywhere (configurable, marked unverified): the exact length of the preview/confirmation window (the screenshots show ~00:00:59), what happens if the candidate does not confirm in that window (the app auto-confirms), whether breaks exist between papers (the app has none), how double spaces between words are treated.

## Mock test (S2, S3)

* Available from 05-12-2026. Login with application number + date of birth + OTP.
* Mock Hindi speed test (3 minutes) then mock English speed test (3 minutes); the upper part of the screen shows the "Master" paragraph, the lower part is for typing; at Remaining Time 00:00 a result screen highlights errors with red underlines. "This Mock Test environment is for practice purposes only. The actual exam environment may differ." The mock can be taken multiple times.

## Official sample efficiency questions (S4)

Word (Hindi): 1. पहले पैराग्राफ को अंडरलाइन करे । 2. तृतीय पैराग्राफ को इटैलिक फॉन्ट इफेक्ट करे । 3. आखरी पैराग्राफ को बोल्ड इफेक्ट करे । 4. द्वितीय पैराग्राफ की फॉण्ट साइज 13pt करे । 5. पहले पैराग्राफ को सेंटर एलाइन करे ।

Excel (English): 1. Calculate total score on "Total Score" column of Sub-1 and Sub-2 columns using appropriate formula/ function. 2. Apply underline effect on 1st title row of given table. 3. Apply bold effect on 3rd row of given table. 4. Underline A5 cell.

Marks per sample question and the preloaded files are not published; the app's version of this sample marks those fields as unverified.

## Previous-year papers

* The official RSMSSB archive (https://rsmssb.rajasthan.gov.in/show_archived?...) publishes written-exam papers; no Phase-II efficiency paper with its preloaded document has been found there.
* The 2025 Phase-II efficiency papers (Word set H14, Excel set Q-6, exam of 21-01-2025) circulate only as candidate copies. An independent site (keyboardian.com/efficiency/rssb-ldc-2025-papers) publishes a transcription of the questions and marks and states that its documents are its own, not the Board's. The app therefore does **not** ship these as "previous-year papers": it lists them as a documented gap, with a model paper that follows the published marks pattern (Word: 5 questions × parts of 1+2+2 marks; Excel: ten 1-mark tasks + 2 + 2 + 3 + 4 + 4), clearly labelled MODEL PAPER. Verified papers can be added through the admin panel without code changes.
