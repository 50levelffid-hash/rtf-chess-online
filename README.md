# RTF Chess

Khulte hi **splash animation**, phir **lobby** — naam ek baar likho, phone me save ho jata hai, baar-baar nahi mangta. Lobby me 3 bade mode card:

- 🌐 **Online 1v1 Chess (Mic On)** — Match Dhundho (koi bhi player, wait queue) ya Room Code bana kar dost ko bhejo. Mic voice (WebRTC): dost ki awaaz bina mic on kiye sunai degi, bolne ke liye hi Mic On. Server har chaal check karta hai. **Har chaal ke liye 60 second ka timer** dono ko badi ghadi me dikhta hai — time khatm ho to us player ki taraf se medium bot apne aap chaal chal deta hai (best chaal nahi), phir dusre ka timer shuru. **Ek match me kul 4 timeout ho jayein to wahi player haar jata hai** — ginti naam ke paas ⏱ 0/4 dikhti hai, server par rehti hai, rematch par zero. Timer sirf online mode me hai, AI/offline par nahi. Resign + Rematch (rang badal jate hain), connection jaye to 60 second me wapas.
- 🤖 **Vs AI Computer** — Aasan / Medium / Hard / Impossible, safed ya kaala chuno. Tagda AI (opening book + gehri search), engine page ke andar hi hai.
- 👥 **Offline Dost ke Saath** — ek hi mobile par do dost baari-baari khelo. **Bina internet chalta hai**: page ek baar khul jaye to service worker use save kar leta hai, server/internet band ho tab bhi Vs AI aur Offline mode chalega (online ko internet chahiye hi).

Har chaal par awaaz, capture par zor ki, check par ghanti, checkmate par alag dhun. 🔊 Awaaz On/Band button, choice save rehti hai. Castling, en passant, promotion — saare asli rules. Mobile responsive.

## Chalana
```
npm install
npm start
```
Phir browser me `http://localhost:3000`

## Host karna
Railway / Render par GitHub repo se deploy karo. Start command `npm start`, PORT apne aap milta hai. Mic ke liye HTTPS chahiye (Railway/Render ka link HTTPS hota hai, chalega). Deploy me `public/index.html`, `public/sw.js` aur `public/manifest.webmanifest` teeno jane chahiye (offline cache ke liye).

## Test
```
npm test
```
2 client se matchmaking, chaal validation, room code, mic signaling, resign/rematch test hota hai. `timer-test.js` me timer chhota (900ms) karke auto medium chaal, timer reset, disconnect/reconnect sync aur game-end par timer band test hota hai.

Version 14: RTF PRO LEAGUE + Metro.
