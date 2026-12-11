# Render Free Demo
A tiny Flask app deployed on Render's free tier. No card, 512MB RAM, sleeps after 15 min idle.
Start: gunicorn app:app --bind 0.0.0.0:$PORT
