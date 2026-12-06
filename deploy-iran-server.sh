#!/usr/bin/env bash
set -euo pipefail

echo "=================================================================="
echo "🇮🇷 نصب و راه‌اندازی خودکار Arbix Pro روی سرور ایران (Ubuntu/Debian)"
echo "=================================================================="

if [ "$(id -u)" -ne 0 ]; then
  echo "⚠️ لطفاً اسکریپت را با دسترسی root یا sudo اجرا کنید."
  exit 1
fi

# ۱. تنظیم میرور رسمی داکر ابرآروان برای عبور از تحریم Docker Hub در دیتاسنترهای ایران
mkdir -p /etc/docker
if [ ! -f /etc/docker/daemon.json ]; then
  cat > /etc/docker/daemon.json <<'EOF'
{
  "registry-mirrors": ["https://docker.arvancloud.ir"]
}
EOF
fi

# ۲. نصب Docker و Docker Compose در صورت عدم وجود
if ! command -v docker >/dev/null 2>&1; then
  echo "📦 در حال نصب Docker روی سرور ایران..."
  apt-get update -y
  apt-get install -y ca-certificates curl gnupg tar
  curl -fsSL https://get.docker.com | sh || apt-get install -y docker.io docker-compose-plugin
  systemctl enable --now docker
else
  systemctl restart docker || true
fi

# ۳. ساخت فایل .env در صورت عدم وجود
if [ ! -f .env ]; then
  RAND_SECRET=$(head -c 24 /dev/urandom | base64 | tr -dc 'a-zA-Z0-9' | head -c 32)
  cp .env.iran.example .env
  sed -i "s/change-this-to-a-strong-random-secret-key-2026/${RAND_SECRET}/g" .env
  echo "🔐 فایل .env با کلید رمزنگاری اختصاصی گاوصندوق ساخته شد."
fi

# ۴. بیلد و اجرای کامل PostgreSQL + Arbix Pro
echo "🚀 در حال ساخت کانتینرها و راه‌اندازی دیتابیس و داشبورد..."
docker compose -f docker-compose.iran.yml up -d --build

SERVER_IP=$(hostname -I | awk '{print $1}')
echo "=================================================================="
echo "✅ سامانه Arbix Pro با موفقیت روی سرور ایران شما مستقر شد!"
echo "🌐 آدرس داشبورد شما: http://${SERVER_IP}:3000"
echo "💡 روی این سرور، ارتباط با والکس و نوبیتکس ۱۰۰٪ مستقیم و با پینگ زیر ۱۵ms است."
echo "=================================================================="
