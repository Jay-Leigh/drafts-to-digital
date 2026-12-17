# Guide: phone test of the audio converter spike

What this is: a test page that checks whether your phone can turn a long recording into small MP3 pieces (the first step of audio transcription). Nothing is uploaded. The file stays on your phone. Your results decide the length limit for each phone and format.

Page: https://studenttools.jelliapps.com/audio-spike.html (not linked from the app, not indexed)

## 1. What you need
- An iPhone with Safari, and an Android phone with Chrome. A desktop browser is a bonus for comparison.
- Wi-Fi, a charger, and Low Power Mode off (iPhone) or Battery Saver off (Android).
- Test recordings. Six files in total: an MP3 and an M4A, each at about 20 minutes, 1 hour and 3 hours. They do not need to be speech.

## 2. Make the test files (pick one way)
Easiest, no tools: record yourself with Voice Memos (iPhone, gives .m4a) or any recorder app, or download a long public-domain audiobook MP3 (for example from LibriVox). Use what you already have for the lengths you can get.

On a PC with ffmpeg (one line per file, makes a quiet tone so files are small):
```
ffmpeg -f lavfi -i "sine=frequency=440:duration=1200" -c:a libmp3lame -b:a 64k t20.mp3
ffmpeg -f lavfi -i "sine=frequency=440:duration=3600" -c:a libmp3lame -b:a 64k t60.mp3
ffmpeg -f lavfi -i "sine=frequency=440:duration=10800" -c:a libmp3lame -b:a 64k t180.mp3
ffmpeg -f lavfi -i "sine=frequency=440:duration=1200" -c:a aac -b:a 64k t20.m4a
ffmpeg -f lavfi -i "sine=frequency=440:duration=3600" -c:a aac -b:a 64k t60.m4a
ffmpeg -f lavfi -i "sine=frequency=440:duration=10800" -c:a aac -b:a 64k t180.m4a
```
Copy them to the phone through cloud storage (Drive or iCloud) or a cable. A real lecture is a better test than a tone for the "speech" column; use one for at least the 20-minute run.

## 3. Run each test (about 5 to 20 minutes each)
1. Close other tabs and apps. Plug in the phone.
2. Open the page. Tap **Choose file** and pick the file.
3. Leave the settings alone. Tap **Start**.
4. Keep the screen on and this tab in front. Do not switch apps or lock the phone. (iPhone may ignore the keep-awake request, so stay on the page.)
5. When it says **Done**, tap **Play** on chunk 1 and listen for a few seconds. Tap **Blob and seek test** once per phone.
6. Tap **Copy report**. Paste the whole text into the chat. Do this even when it fails.

Order to test: 20 minutes first (MP3, then M4A), then 1 hour, then 3 hours. If a size fails, skip the larger ones of that format and tell me.

## 4. If something goes wrong
- The tab reloads, or the browser says "a problem repeatedly occurred": open the page again. It shows where the previous run died. Paste that note, and tell me the file, its length, and the phone model and OS version.
- The page says "unsupported here" for a format: that is a valid result. Paste the report.
- The phone gets hot, slow or stops responding: note it and stop. That also tells us the limit.

## 5. What to tell me with each report
- Phone model and OS version, browser (Safari or Chrome), battery saver or low power on or off.
- File type and length, and about how long the run took.
- Anything odd: stalls, a freeze, the screen dimming, audio that sounds wrong when you press Play.

## 6. What happens next
I use the reports to set a length limit per phone and format (for example "up to 1 hour on iPhone for M4A"). A format that cannot run on a phone is shown a clear message instead of crashing. Pass marks: no crash, at least 10 times faster than real time, 16 kHz output, and chunks made of 144-byte frames.
