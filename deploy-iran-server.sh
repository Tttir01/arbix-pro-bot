#!/usr/bin/env bash
set -euo pipefail
umask 077

if [ -L .env ]; then
  echo "❌ فایل .env نباید symlink باشد."
  exit 1
fi
if [ -e .env ] && [ ! -f .env ]; then
  echo "❌ مسیر .env باید یک فایل عادی باشد."
  exit 1
fi
if [ -f .env ]; then chmod 600 .env; fi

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
  RAND_SESSION_SECRET=$(od -An -N32 -tx1 /dev/urandom | tr -d ' \n')
  RAND_OWNER_PASSWORD=$(od -An -N24 -tx1 /dev/urandom | tr -d ' \n')
  RAND_DB_PASSWORD=$(od -An -N32 -tx1 /dev/urandom | tr -d ' \n')
  RAND_VAULT_SECRET=$(od -An -N32 -tx1 /dev/urandom | tr -d ' \n')
  cp .env.iran.example .env
  sed -i \
    -e "s/^ARBIX_OWNER_PASSWORD=.*/ARBIX_OWNER_PASSWORD=${RAND_OWNER_PASSWORD}/" \
    -e "s/^ARBIX_SESSION_SECRET=.*/ARBIX_SESSION_SECRET=${RAND_SESSION_SECRET}/" \
    -e "s/^POSTGRES_PASSWORD=.*/POSTGRES_PASSWORD=${RAND_DB_PASSWORD}/" \
    -e "s/^ARBIX_VAULT_SECRET=.*/ARBIX_VAULT_SECRET=${RAND_VAULT_SECRET}/" \
    -e "s|^DATABASE_URL=.*|DATABASE_URL=postgresql://postgres:${RAND_DB_PASSWORD}@postgres:5432/app_db|" \
    .env
  chmod 600 .env
  echo "🔐 فایل .env با کلیدهای رمزنگاری، دیتابیس و ورود اختصاصی ساخته شد."
  echo "🔑 رمز ورود اولیه مالک را همین حالا ذخیره کنید: ${RAND_OWNER_PASSWORD}"
fi

# Compose interpolates this value into DATABASE_URL, so accept only sufficiently long URL-safe secrets.
POSTGRES_PASSWORD_VALUE=$(sed -n 's/^POSTGRES_PASSWORD=//p' .env | tail -n 1)
if [[ ! "$POSTGRES_PASSWORD_VALUE" =~ ^[A-Za-z0-9_-]{32,}$ ]]; then
  echo "❌ POSTGRES_PASSWORD در .env باید دست‌کم ۳۲ نویسهٔ یکتا و فقط شامل حروف، اعداد، _ یا - باشد."
  exit 1
fi
VAULT_SECRET_VALUE=$(sed -n 's/^ARBIX_VAULT_SECRET=//p' .env | tail -n 1)
if [[ ${#VAULT_SECRET_VALUE} -lt 32 || "$VAULT_SECRET_VALUE" == "change-this-to-a-strong-random-secret-key-2026" ]]; then
  echo "❌ ARBIX_VAULT_SECRET باید یک کلید تصادفیِ منحصربه‌فرد با حداقل ۳۲ بایت باشد."
  exit 1
fi
SESSION_SECRET_VALUE=$(sed -n 's/^ARBIX_SESSION_SECRET=//p' .env | tail -n 1)
if [[ ${#SESSION_SECRET_VALUE} -lt 32 || "$SESSION_SECRET_VALUE" == "change-this-to-a-random-session-signing-secret-minimum-32-chars" ]]; then
  echo "❌ ARBIX_SESSION_SECRET باید دست‌کم ۳۲ بایت تصادفی باشد و از مقدار نمونه استفاده نکند."
  exit 1
fi
OWNER_PASSWORD_VALUE=$(sed -n 's/^ARBIX_OWNER_PASSWORD=//p' .env | tail -n 1)
if [[ ${#OWNER_PASSWORD_VALUE} -lt 16 || "$OWNER_PASSWORD_VALUE" == "change-this-to-a-long-unique-owner-password" ]]; then
  echo "❌ ARBIX_OWNER_PASSWORD باید دست‌کم ۱۶ نویسه باشد و از مقدار نمونه استفاده نکند."
  exit 1
fi
chmod 600 .env

# ۴. بیلد و اجرای کامل PostgreSQL + Arbix Pro
echo "🚀 در حال ساخت کانتینرها و راه‌اندازی دیتابیس و داشبورد..."
docker compose -f docker-compose.iran.yml up -d --build

echo "=================================================================="
echo "✅ سامانه Arbix Pro با موفقیت روی سرور ایران شما مستقر شد!"
echo "🔒 برنامه فقط روی 127.0.0.1:3000 در دسترس است؛ برای انتشار، یک reverse proxy دارای HTTPS تنظیم کنید."
echo "💡 روی این سرور، ارتباط با والکس و نوبیتکس از سرور ایران انجام می‌شود."
echo "=================================================================="
