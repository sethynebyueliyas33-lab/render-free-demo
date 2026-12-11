from flask import Flask
import os, platform, datetime
app = Flask(__name__)

@app.route("/")
def index():
    now = datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    return f"""<!doctype html><html><head><meta charset="utf-8"><title>Render Free Demo</title></head>
<body style="font-family:sans-serif;max-width:640px;margin:60px auto;padding:0 20px">
<h1>Render 免费版跑通了 🚀</h1>
<p>这是一台 Render 免费 Web Service，0 元，不绑卡。</p>
<ul>
<li>Python {platform.python_version()}</li>
<li>主机 {platform.node()}</li>
<li>时间 {now}</li>
</ul>
<p>15 分钟没人访问会休眠，下次访问约 1 分钟唤醒。</p>
</body></html>"""

@app.route("/health")
def health():
    return {"status": "ok", "service": "render-free-demo"}

if __name__ == "__main__":
    app.run(host="0.0.0.0", port=int(os.environ.get("PORT", 10000)))
