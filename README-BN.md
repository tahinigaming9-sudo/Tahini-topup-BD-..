# TAHINI TOPUP BD — Hosting Guide (বাংলা)

## কী আছে
- Node.js / Express backend
- SQLite database: `/var/data/store.db`
- SQLite-backed login sessions
- User registration/login, package list, wallet deposit requests, order history
- Admin dashboard, product management, deposit approval
- Duplicate TrxID block, login rate limit, secure cookies on HTTPS

## Render-এ Deploy
1. এই ZIP extract করে সব ফাইল GitHub repository-তে upload করুন।
2. Render-এ New > Blueprint নির্বাচন করে GitHub repository connect করুন; অথবা New > Web Service দিয়ে repository connect করুন।
3. `render.yaml` ব্যবহার করলে Render service এবং Persistent Disk সেটআপের প্রস্তাব দেখাবে। Disk সহ Starter plan paid।
4. Environment variables দিন:
   - `ADMIN_EMAIL`: আপনার admin email
   - `ADMIN_PASSWORD`: নিজস্ব শক্তিশালী পাসওয়ার্ড (কমপক্ষে 12 অক্ষর)
   - `SESSION_SECRET`: কমপক্ষে 32 অক্ষরের random secret (Blueprint এটি generate করবে)
   - `BKASH_NUMBER`: আপনার বৈধ পেমেন্ট নম্বর
   - `NAGAD_NUMBER`: আপনার বৈধ পেমেন্ট নম্বর
5. Deploy শেষ হলে `https://আপনার-সার্ভিস.onrender.com/health` খুলুন; `{"status":"ok"}` এলে সার্ভার চলছে।
6. Admin: `/admin/login`; User: `/register`।

## গুরুত্বপূর্ণ
- `render.yaml` Persistent Disk-সহ Starter Web Service নির্ধারণ করে; এটি ফ্রি নয়। SQLite-কে restart/redeploy-এর পরও রাখতে Persistent Disk প্রয়োজন।
- `.env` বা আসল পাসওয়ার্ড GitHub-এ upload করবেন না।
- bKash/Nagad এখানে manual deposit verification। TrxID জমা দিলেই wallet-এ টাকা যোগ হয় না; Admin নিজে merchant/account-এ যাচাই করে approve করবেন।
- Free Fire-এ স্বয়ংক্রিয় diamond delivery নেই। তার জন্য অনুমোদিত top-up provider/API এবং আলাদা integration লাগবে।
- Admin প্যানেলে order status পরিবর্তন করলেই Free Fire-এ diamond পাঠানো হয় না।
- Production-এ ব্যবহার করার আগে নিজের পেমেন্ট নম্বর, দাম, প্যাকেজ এবং ব্যবসায়িক অনুমতি যাচাই করুন।
- পুরোনো server.js-এর `store.db`-এ আগে থেকে তথ্য থাকলে সেটি নতুন সার্ভারে স্বয়ংক্রিয়ভাবে আসবে না। প্রয়োজন হলে পুরোনো database নিরাপদে migrate করতে হবে।
- Admin password change করতে Render Environment-এ `ADMIN_PASSWORD` বদলে redeploy করুন। Password source code-এ hardcode করবেন না।

## Local test
Node.js 20+ install করে project folder-এ:
```bash
npm install
cp .env.example .env
npm start
```
তারপর `http://localhost:3000` খুলুন. Local test-এর `.env`-এ production validation এড়াতে `NODE_ENV=development` রাখুন.
