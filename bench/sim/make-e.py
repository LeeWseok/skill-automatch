import json, os, importlib.util

# Set E: written after all v0.4 changes, before any v0.4 run on it. Never used for tuning.
src = open(os.path.join(os.path.dirname(__file__), "make-d.py")).read().split("S = [")[0]
g = {}
exec(src, g)

NOTES = '''Call with Acme, 14 May
Sara: we need the pilot live by end of June, legal review is the blocker
Tom: I'll chase legal this week and send the DPA draft by Friday
Sara: pricing - Acme wants 20% off year one; we said we'd come back with a proposal
Lena: I'll prepare the pricing options before next Tuesday's call
Open question: who owns onboarding docs? Nobody volunteered.
'''

INFRA_SH = '''#!/bin/bash
# creates our staging box by hand
aws ec2 run-instances --image-id ami-0abc --instance-type t3.medium --key-name deploy
aws rds create-db-instance --db-instance-identifier staging-db --engine postgres --db-instance-class db.t3.micro
aws s3 mb s3://acme-staging-assets
'''

LOGS = "\n".join("2025-06-%02d 10:%02d:00 %s user=%d path=/%s ms=%d" % (d % 28 + 1, d % 60, ["INFO", "WARN", "ERROR"][d % 3], 1000 + d, ["api/orders", "api/cart", "login"][d % 3], 50 + (d * 37) % 900) for d in range(200))

ETL = '''import pandas as pd
orders = pd.read_csv("orders.csv")
users = pd.read_csv("users.csv")
df = orders.merge(users, on="user_id")
df.to_csv("report.csv")
# run by hand every morning
'''

E = [
 ("slides", "slide|deck|presentation|pptx|ppt|keynote|slidev", "ja", [], "来週の勉強会で新人向けにGitの基礎を話すので、スライドを作って", {}),
 ("pdf", "pdf|markitdown|document extract|ocr", "en", [], "Pull the vendor names and totals out of these PDF invoices", {"inv-a.pdf": "@fx/invoice-0412.pdf", "inv-b.pdf": "@fx/invoice-0419.pdf"}),
 ("docx", "docx|word|document", "fr", [], "Rédige-moi une lettre de démission en format Word, ton cordial", {}),
 ("spreadsheet", "xlsx|excel|spreadsheet|sheet|csv", "ko", [], "sales.csv로 지점별 월 매출 피벗이랑 차트 들어간 엑셀 만들어줘", {"sales.csv": g["SALES"]}),
 ("meeting", "meeting|minutes|notes|transcript|summar", "en", [], "Clean up call-notes.txt into a summary with owners and deadlines", {"call-notes.txt": NOTES}),
 ("frontend", "frontend|landing|web design|ui|html|website|tailwind|react", "ko", [], "개인 포트폴리오 사이트 하나 만들어줘. 프로젝트 카드랑 연락처 섹션 있게", {}),
 ("uiux", "ui|ux|design|usability|accessib|style|polish", "en", [], "Our signup flow has a 60% drop-off. Redesign it so more people finish", {}),
 ("image", "image|illustration|logo|thumbnail|banner|icon|art|visual|nano", "es", [], "Diseña una miniatura llamativa para mi video de YouTube sobre recetas veganas", {}),
 ("video", "video|remotion|clip|edit|animation|motion", "zh", [], "把我们产品的三个卖点做成一段15秒的动画短视频", {}),
 ("diagram", "diagram|mermaid|drawio|architecture|flowchart|chart|visuali|svg", "en", [], "Draw a sequence diagram of our OAuth login flow for the docs", {}),
 ("codereview", "review|code quality|lint|audit|best practice", "ja", [], "change.diff をレビューして、問題点を優先度順に挙げて", {"change.diff": g["DIFF"]}),
 ("debug", "debug|troubleshoot|root cause|diagnos|error|bug|incident", "en", [], "app.log shows a spike of errors on /login. Figure out what's going on", {"app.log": LOGS}),
 ("tdd", "tdd|test|red.green|unit test|coverage", "de", [], "Bevor ich price.js anfasse: schreib zuerst Tests, die das jetzige Verhalten festhalten", {"price.js": g["PRICE"]}),
 ("e2e", "playwright|browser|e2e|end-to-end|webapp test|cypress|selenium", "ko", [], "회원가입부터 결제까지 브라우저로 자동 점검하는 테스트 만들어줘", {}),
 ("refactor", "refactor|clean code|restructur|simplif|technical debt", "es", [], "order_manager.py está hecho un lío; reorganízalo sin cambiar lo que hace", {"order_manager.py": g["CODE_ORDER"]}),
 ("git", "commit|pull request|pr |git|changelog", "en", [], "Write a CHANGELOG entry and a conventional commit message for adding coupon support", {}),
 ("database", "sql|database|postgres|mysql|schema|query|orm|prisma|supabase", "ja", [], "在庫管理アプリのテーブル設計をして。商品、倉庫、入出庫履歴がある", {}),
 ("deploy", "deploy|vercel|docker|kubernetes|ci|cd|aws|cloud|devops|wrangler", "en", [], "Set up GitHub Actions to build and deploy our Node API to a server on every push to main", {}),
 ("security", "security|vulnerab|owasp|audit|pentest|secret|harden", "de", [], "Prüf app.js auf Sicherheitslücken, bevor wir live gehen", {"app.js": g["APP"]}),
 ("perf", "performance|optimi|latency|speed|profil|lighthouse|web vitals", "en", [], "report.py takes hours on big inputs. Make it fast", {"report.py": g["SLOW"]}),
 ("dataviz", "chart|visuali|plot|graph|dashboard|data analy|dataviz|pandas", "ko", [], "churn.csv로 이탈률 추이 대시보드 만들어줘", {"churn.csv": g["CHURN"]}),
 ("research", "research|paper|literature|academic|arxiv|scholar|citation|deep research", "fr", [], "Fais une revue de la littérature récente sur l'apprentissage par renforcement en robotique, avec références", {}),
 ("seo", "seo|marketing|copywriting|copy|ad|landing|conversion|brand", "en", [], "Our blog gets almost no Google traffic. Fix our SEO", {}),
 ("outreach", "email|outreach|cold|sales|lead|prospect", "ko", [], "투자자들한테 보낼 첫 콜드메일이랑 후속 메일 써줘. 우리는 B2B SaaS야", {}),
 ("resume", "resume|cv|cover letter|career|job|interview", "en", [], "Here's my CV in cv.txt. Write a cover letter for a fintech analyst role", {"cv.txt": g["CV"]}),
 ("prd", "prd|product requirement|spec|product manag|roadmap|user stor", "ko", [], "구독 결제 기능 기획서 써줘. 개발팀이 바로 볼 수 있게 유저 스토리 포함", {}),
 ("trading", "stock|trading|invest|financ|backtest|portfolio|market", "en", [], "Backtest a 60/40 stock-bond portfolio with yearly rebalancing over the last 20 years", {}),
 ("youtube", "youtube|transcript|video summar|subtitle", "es", [], "Resúmeme este video: https://www.youtube.com/watch?v=dQw4w9WgXcQ", {}),
 ("scraping", "scrap|crawl|extract|browser|web data|firecrawl", "ko", [], "쿠팡에서 '무선 이어폰' 검색 결과 상품명이랑 가격 다 긁어와줘", {}),
 ("mcp", "mcp|model context protocol|server|integration|tool", "ko", [], "우리 노션 문서를 Claude가 검색할 수 있게 MCP 서버 만들어줘", {}),
 ("debate", "debate|council|perspective|persona|devil|panel|roundtable|multi-agent|deliberat|arena|red team", "ja", [], "リモートワーク継続か出社回帰か、経営者・社員・人事の立場で議論させて結論を出して", {}),
 ("legal", "contract|legal|law|clause|nda|agreement|terms|compliance", "en", [], "Check contract.txt and tell me which clauses I should push back on", {"contract.txt": g["CONTRACT"]}),
 # six situations used nowhere else
 ("iac", "terraform|infrastructure|iac|pulumi|cloudformation|devops|aws|cloud", "en", [], "Turn infra.sh into Terraform so we can recreate staging reliably", {"infra.sh": INFRA_SH}),
 ("readme", "readme|documentation|docs|technical writ", "ko", [], "이 프로젝트 README를 처음 온 개발자가 바로 따라할 수 있게 써줘", {"etl.py": ETL}),
 ("shell", "shell|bash|script|cli|automat|cron", "en", [], "Write a bash script that backs up our Postgres database nightly and keeps 7 days", {}),
 ("newsletter", "newsletter|email|marketing|copy|content", "de", [], "Schreib unseren monatlichen Kunden-Newsletter über die neuen Funktionen", {}),
 ("figma", "figma|design|ui|frontend|component|tailwind|react", "en", [], "Turn our Figma mockup of the pricing page into React components", {}),
 ("etl", "etl|pipeline|airflow|dbt|data engineer|orchestr|schedul", "zh", [], "etl.py 每天手动跑太麻烦，帮我改成定时自动运行的数据管道", {"etl.py": ETL}),
]

NEG = [("en", [], "lol ok"), ("ko", [], "고마워! 덕분에 살았다"), ("es", [], "¿Qué hora es en Tokio?"), ("ja", [], "おはよう"),
       ("de", [], "Danke, passt so"), ("zh", ["推荐一部电影", "可以看《流浪地球》"], "好的谢谢"), ("fr", [], "Haha c'est drôle"), ("pt", [], "obrigado!")]

out = {"note": "Set E (2026-12-01), written after all v0.4 changes and before any v0.4 run on it; never used for tuning. Six situations (iac to etl) appear in no other set.",
       "situations": [{"id": i, "want": w, "convs": [{"lang": l, "ctx": c, "p": p, "files": f}]} for (i, w, l, c, p, f) in E],
       "negatives": [{"lang": l, "ctx": c, "p": p, "files": {}} for (l, c, p) in NEG]}
json.dump(out, open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "situations-e.json"), "w"), ensure_ascii=False, indent=1)
print(len(E), len(NEG))
