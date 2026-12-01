import json

CODE_ORDER = '''class OrderManager:
    def __init__(self, db, mailer, logger):
        self.db = db; self.mailer = mailer; self.logger = logger
    def create_order(self, user_id, items):
        total = 0
        for i in items:
            total += i["price"] * i["qty"]
        if total > 1000:
            total = total * 0.9
        oid = self.db.insert("orders", {"user": user_id, "total": total})
        self.mailer.send(self.db.get("users", user_id)["email"], "Order %s" % oid)
        self.logger.info("order %s" % oid)
        return oid
    def refund(self, order_id): ...
    def export_csv(self, path):
        rows = self.db.all("orders")
        f = open(path, "w")
        for r in rows:
            f.write("%s,%s,%s\\n" % (r["id"], r["user"], r["total"]))
    def send_weekly_report(self): ...
    def apply_coupon(self, order_id, code):
        if code == "WELCOME10": return 0.1
        if code == "VIP20": return 0.2
    def calc_tax(self, total, country):
        if country == "DE": return total * 0.19
        if country == "FR": return total * 0.2
        return 0
    def render_invoice_html(self, order_id): ...
    def sync_inventory(self): ...
    def cleanup_old_orders(self): ...
'''

DIFF = '''diff --git a/api/users.js b/api/users.js
--- a/api/users.js
+++ b/api/users.js
@@ -10,6 +10,14 @@ router.get('/users/:id', async (req, res) => {
   res.json(user);
 });
+
+router.get('/users/search', async (req, res) => {
+  const q = req.query.q;
+  const rows = await db.query("SELECT * FROM users WHERE name LIKE '%" + q + "%'");
+  res.json(rows);
+});
+
+router.delete('/users/:id', async (req, res) => { await db.query('DELETE FROM users WHERE id = ' + req.params.id); res.send('ok'); });
'''

UPLOAD = '''import pandas as pd

def load_upload(path):
    df = pd.read_excel(path)
    df.columns = ["date", "item", "qty", "price"]
    df["date"] = pd.to_datetime(df["date"], format="%Y-%m-%d")
    return df[df["qty"] > 0]
'''

LOG = '''2025-05-02 10:11:03 INFO upload start file=sales_may.xlsx rows=0
2025-05-02 10:11:03 INFO upload done inserted=0
2025-05-02 10:15:40 INFO upload start file=sales_april.xlsx rows=412
2025-05-02 10:15:41 INFO upload done inserted=412
'''

PRICE = '''export function finalPrice(cart, user) {
  let sum = 0;
  for (const it of cart) sum += it.price * it.qty;
  if (user.isMember) sum = sum * 0.95;
  if (sum >= 50000) return sum;
  return sum + 3000;
}
'''

SLOW = '''import csv, json

def build_report(orders_path, users_path):
    users = list(csv.DictReader(open(users_path)))
    out = []
    for o in csv.DictReader(open(orders_path)):
        for u in users:
            if u["id"] == o["user_id"]:
                out.append({**o, "name": u["name"]})
        out = sorted(out, key=lambda r: r["created_at"])
    return json.dumps(out)
'''

APP = '''const express = require("express");
const app = express();
const STRIPE_KEY = "sk_live_51Hx_REDACTED_EXAMPLE";
app.use(express.json());
app.post("/login", (req, res) => {
  const { user, pass } = req.body;
  db.query(`SELECT * FROM users WHERE name='${user}' AND pass='${pass}'`, (e, r) => res.json(r));
});
app.get("/file", (req, res) => res.sendFile(__dirname + "/uploads/" + req.query.name));
app.listen(3000);
'''

MEETING = '''[10:02] 민수: 다음 달 출시 일정 다시 봐야 할 것 같아요. 결제 모듈 QA가 밀렸어요.
[10:04] 지영: QA는 제가 이번 주 금요일까지 끝낼게요.
[10:05] 현우: 그럼 출시는 6월 20일로 미루는 걸로 하죠. 마케팅 쪽에는 제가 알릴게요.
[10:09] 민수: 앱스토어 스크린샷도 새로 필요해요. 디자인팀에 요청은 누가 하죠?
[10:10] 지영: 제가 할게요. 다음 주 화요일까지 받을게요.
[10:14] 현우: 가격 정책은 아직 결론 안 났으니 다음 회의 안건으로 넘깁시다.
'''

CHURN = "month,active_customers,churned\n" + "\n".join(
    "%d-%02d,%d,%d" % (2021 + m // 12, m % 12 + 1, 1200 + m * 18, 40 + (m * 7) % 23) for m in range(60))

SALES = "date,store,product,qty,unit_price\n" + "\n".join(
    "2025-04-%02d,%s,%s,%d,%d" % (d % 28 + 1, ["Gangnam", "Hongdae", "Pangyo"][d % 3], ["Latte", "Americano", "Croissant", "Bagel"][d % 4], 3 + d % 9, [5500, 4500, 3800, 3500][d % 4]) for d in range(120))

DIRTY = "name,email,phone,signup\n" + "\n".join([
    "Kim Minji,minji@example.com,010-1234-5678,2024/03/01", "kim minji ,MINJI@EXAMPLE.COM,01012345678,2024-03-01",
    "Lee Jun,,010 2222 3333,03-05-2024", "Park Soo,soo@example,010-9999-0000,2024.03.07", "Lee Jun,jun@example.com,,2024-03-05"])

CONTRACT = '''SERVICE AGREEMENT (draft)
1. Term. This agreement renews automatically for successive 3-year terms unless cancelled 180 days before renewal.
2. Fees. Provider may change fees at any time with notice by email.
3. Liability. Client's liability is unlimited. Provider's total liability is capped at one month of fees.
4. IP. All work product, including Client's pre-existing materials provided to Provider, becomes Provider's property.
5. Termination. Provider may terminate for convenience with 7 days notice. Client may terminate only for material breach.
6. Governing law. Laws of the Cayman Islands; disputes in Provider's chosen venue.
'''

CV = '''Marta Rossi
Junior accountant, 2 years. Excel, SAP basics. Did month-end closing for 3 subsidiaries. Reduced closing time from 8 to 5 days.
Hobbies: hiking, cooking.
'''

S = [
 ("slides", "slide|deck|presentation|pptx|ppt|keynote|slidev", "pt", [], "Preciso apresentar os resultados do trimestre para a diretoria na sexta, monta os slides pra mim", {}),
 ("pdf", "pdf|markitdown|document extract|ocr", "de", [], "In diesem Ordner liegen Rechnungen als PDF. Lies Lieferant, Datum und Gesamtbetrag aus und mach eine Liste", {"invoice-0412.pdf": "@fx/invoice-0412.pdf", "invoice-0419.pdf": "@fx/invoice-0419.pdf"}),
 ("docx", "docx|word|document", "ko", [], "재택근무 운영 규정을 워드 파일로 만들어줘. 조항 번호 붙여서", {}),
 ("spreadsheet", "xlsx|excel|spreadsheet|sheet|csv", "en", [], "sales.csv has April sales by store. Turn it into an Excel workbook with a summary sheet and formulas", {"sales.csv": SALES}),
 ("meeting", "meeting|minutes|notes|transcript|summar", "ko", [], "meeting.txt가 오늘 회의 채팅이야. 결정사항이랑 담당자별 할 일로 정리해줘", {"meeting.txt": MEETING}),
 ("frontend", "frontend|landing|web design|ui|html|website|tailwind|react", "ja", [], "新しく出すアプリの紹介ページを作りたい。ダウンロードボタンと機能紹介があるもの", {}),
 ("uiux", "ui|ux|design|usability|accessib|style|polish", "zh", ["我们的后台管理页面字段太多了"], "帮我重新设计一下，让运营同事用起来不那么累", {}),
 ("image", "image|illustration|logo|thumbnail|banner|icon|art|visual|nano", "ko", [], "동네 빵집 로고 시안 몇 개 만들어줘. 따뜻한 느낌으로", {}),
 ("video", "video|remotion|clip|edit|animation|motion", "en", [], "Make a 30-second product demo video for our app launch with captions and music", {}),
 ("diagram", "diagram|mermaid|drawio|architecture|flowchart|chart|visuali|svg", "es", [], "Dibuja la arquitectura de nuestro sistema: app móvil, API, cola de mensajes y dos bases de datos", {}),
 ("codereview", "review|code quality|lint|audit|best practice", "en", [], "Review change.diff before I merge it", {"change.diff": DIFF}),
 ("debug", "debug|troubleshoot|root cause|diagnos|error|bug|incident", "ko", ["upload.py로 엑셀을 올리는데 5월 파일만 0건으로 들어가", "app.log도 같이 뒀어"], "원인 찾아서 고쳐줘", {"upload.py": UPLOAD, "app.log": LOG}),
 ("tdd", "tdd|test|red.green|unit test|coverage", "ko", [], "price.js에 쿠폰 할인 기능 넣을 건데, 테스트부터 먼저 짜고 시작하자", {"price.js": PRICE}),
 ("e2e", "playwright|browser|e2e|end-to-end|webapp test|cypress|selenium", "fr", [], "Automatise un test qui ouvre notre site, ajoute un produit au panier et vérifie le paiement", {}),
 ("refactor", "refactor|clean code|restructur|simplif|technical debt", "en", [], "order_manager.py has grown into a god class. Split it into sensible pieces, same behavior", {"order_manager.py": CODE_ORDER}),
 ("git", "commit|pull request|pr |git|changelog", "ja", [], "今回の変更をまとめて、レビューしやすいプルリクの説明文を書いて", {}),
 ("database", "sql|database|postgres|mysql|schema|query|orm|prisma|supabase", "en", [], "Design the Postgres schema for a clinic booking system: doctors, patients, slots, appointments", {}),
 ("deploy", "deploy|vercel|docker|kubernetes|ci|cd|aws|cloud|devops|wrangler", "ko", [], "Next.js로 만든 사이트 도메인 연결해서 배포까지 해줘", {}),
 ("security", "security|vulnerab|owasp|audit|pentest|secret|harden", "en", [], "Check app.js for security problems before we go live", {"app.js": APP}),
 ("perf", "performance|optimi|latency|speed|profil|lighthouse|web vitals", "ko", [], "report.py가 주문 10만 건 넘어가니까 몇 시간씩 걸려. 빠르게 만들어줘", {"report.py": SLOW}),
 ("dataviz", "chart|visuali|plot|graph|dashboard|data analy|dataviz|pandas", "de", [], "churn.csv enthält fünf Jahre Kundendaten. Zeig mir mit Grafiken, wie sich die Abwanderung entwickelt", {"churn.csv": CHURN}),
 ("research", "research|paper|literature|academic|arxiv|scholar|citation|deep research", "en", [], "What does the evidence say about screen time and teenagers' sleep? I need sources for a school board talk", {}),
 ("seo", "seo|marketing|copywriting|copy|ad|landing|conversion|brand", "es", [], "Escríbeme los textos de anuncios para Instagram de nuestra nueva línea de café en cápsulas", {}),
 ("outreach", "email|outreach|cold|sales|lead|prospect", "en", ["We sell scheduling software to dental clinics"], "Draft a 3-step cold email sequence for clinic owners", {}),
 ("resume", "resume|cv|cover letter|career|job|interview", "it", [], "Questo è il mio CV in cv.txt. Riscrivilo per candidarmi come financial analyst", {"cv.txt": CV}),
 ("prd", "prd|product requirement|spec|product manag|roadmap|user stor", "en", [], "Write a PRD for adding team workspaces to our note-taking app", {}),
 ("trading", "stock|trading|invest|financ|backtest|portfolio|market", "zh", [], "帮我回测一下：沪深300跌破200日均线卖出、站上买入，这个策略过去十年怎么样", {}),
 ("youtube", "youtube|transcript|video summar|subtitle", "ko", [], "이 강연 핵심만 정리해줘 https://www.youtube.com/watch?v=arj7oStGLkU", {}),
 ("scraping", "scrap|crawl|extract|browser|web data|firecrawl", "en", [], "Pull every job posting from this careers page into a CSV with title, location and link", {}),
 ("mcp", "mcp|model context protocol|server|integration|tool", "en", [], "Build an MCP server that lets Claude read and create Jira tickets", {}),
 ("debate", "debate|council|perspective|persona|devil|panel|roundtable|multi-agent|deliberat|arena|red team", "en", [], "Have a CFO, a CTO and a skeptical customer argue about whether we should rewrite our app, then give me a verdict", {}),
 ("legal", "contract|legal|law|clause|nda|agreement|terms|compliance", "ko", [], "contract.txt 계약서 초안인데 우리한테 불리한 조항 찾아줘", {"contract.txt": CONTRACT}),
 # situations not used when the fixes were written
 ("translate", "translat|locali|i18n|l10n|multilingual", "ko", [], "우리 앱 문자열을 일본어, 스페인어로 현지화해줘. 말투도 자연스럽게", {}),
 ("apidocs", "api doc|documentation|openapi|swagger|readme|docs|technical writ", "en", [], "Write proper API documentation for our REST endpoints so partners can integrate", {}),
 ("a11y", "accessib|a11y|wcag|screen reader", "fr", [], "Vérifie si notre site est utilisable par des personnes malvoyantes et corrige ce qui bloque", {}),
 ("mobile", "mobile|ios|android|react native|flutter|swift|expo", "en", [], "Build me a simple habit tracker app for iPhone and Android", {}),
 ("cleaning", "clean|data quality|dedup|csv|pandas|etl|wrangl|normaliz", "ko", [], "customers.csv 중복이랑 형식 엉망인 거 정리해줘", {"customers.csv": DIRTY}),
 ("game", "game|unity|godot|phaser|three\\.js|pixel", "es", [], "Hazme un juego de plataformas sencillo en el navegador para mi hijo", {}),
]

NEG = [("pt", [], "valeu, ficou ótimo"), ("ko", [], "점심 뭐 먹지"), ("en", [], "what's 15% of 80"),
       ("it", [], "Che bella giornata oggi"), ("ja", [], "ありがとう、助かった"), ("de", ["Kannst du mir einen Film empfehlen?", "Vielleicht Arrival"], "Gute Idee, danke"),
       ("en", [], "Is it Fahrenheit or Celsius in Canada?"), ("zh", [], "哈哈，好的")]

out = {"note": "Set D (2026-12-01), written after the v0.4 changes and before any v0.4 run. Six situations (translate to game) were not used for any earlier fix. Files are placed in the work folder.",
       "situations": [{"id": i, "want": w, "convs": [{"lang": l, "ctx": c, "p": p, "files": f}]} for (i, w, l, c, p, f) in S],
       "negatives": [{"lang": l, "ctx": c, "p": p, "files": {}} for (l, c, p) in NEG]}
json.dump(out, open("situations-d.json", "w"), ensure_ascii=False, indent=1)
print(len(S), len(NEG))
