# Деплой

Приложение упаковано в Docker. Данные (SQLite + загруженные фото) живут в томе `/data`.
При первом запуске на пустом томе автоматически заливаются демо-данные (`SEED_ON_EMPTY=1`).
`NOINDEX=1` закрывает dev-копию от поисковиков (X-Robots-Tag + robots.txt). На боевом домене ставим `NOINDEX=0`.

## Вариант A: свой VPS (рекомендую)
Любой VPS c Ubuntu 22/24, 1 vCPU / 1–2 GB RAM (Hetzner, DigitalOcean Singapore, Vultr Bangkok и т.п.).

1. DNS: A-запись `dev.realgoodwin.com` → IP сервера.
2. На сервере:
   ```bash
   curl -fsSL https://get.docker.com | sh
   git clone https://github.com/<owner>/goodwin-site.git /opt/goodwin-site
   cd /opt/goodwin-site
   cp .env.example .env && nano .env      # SITE_DOMAIN, BASE_URL, SESSION_SECRET, ADMIN_PASSWORD
   docker compose up -d --build
   ```
   Caddy сам выпустит HTTPS-сертификат. Сайт: https://dev.realgoodwin.com, админка: /admin.
3. Автодеплой при каждом пуше в `main` (GitHub Actions, `.github/workflows/deploy.yml`):
   в репозитории Settings → Secrets: `VPS_HOST`, `VPS_USER`, `VPS_SSH_KEY`; Settings → Variables: `DEPLOY_ENABLED=true`.

## После первого запуска: реальные объекты с realgoodwin.com
```bash
cd /opt/goodwin-site
# быстрый превью: фото берутся со старого сайта по ссылкам
docker compose exec app npm run scrape:realgoodwin
docker compose exec app npm run import:realgoodwin -- --remove-demo --remote-photos
# полный перенос с загрузкой ~28 тыс. фото (несколько часов, можно перезапускать)
docker compose exec -d app npm run import:realgoodwin -- --remove-demo
# карта 301-редиректов старых URL
docker compose exec app npm run redirects:realgoodwin
```
Каждая команда идёт через `docker compose exec app`, иначе она запустится на хосте, а не в контейнере.
Тексты районов в уже существующую БД (без пересида): `docker compose exec app npm run content`.

Бэкап: `docker compose exec app sh -c 'tar czf - /data' > backup-$(date +%F).tgz`

## Вариант B: Render.com (сейчас: платный план 0.5c-512mb + диск 10 ГБ, ~$9.50/мес)
1. https://dashboard.render.com → войти через GitHub → New → Blueprint → репозиторий `goodwin-website`, ветка `main`.
   Render возьмёт `render.yaml` (план Free, регион Singapore). В ADMIN_PASSWORD задать пароль админки.
2. Через ~5 минут сайт откроется на `https://goodwin-website-xxxx.onrender.com`.
   На старте база заполняется снимком realgoodwin.com из `seed-data/` (фото по ссылкам на старый CDN).
3. Свой домен: Settings → Custom Domains → `dev.realgoodwin.com`, в Cloudflare `CNAME dev → <имя>.onrender.com`, DNS only.

Фото со старого CDN копируются на диск в фоне (`LOCALIZE_PHOTOS=1`, вручную: `npm run photos:localize`), это около часа.

Ограничения Free (если поставить `plan: free` и убрать `disk`): засыпает после 15 минут без посещений (первое открытие ~1 минута),
диска нет, поэтому правки в админке и заявки пропадают при перезапуске. Для постоянного стенда нужен VPS (вариант A).

## Локально
```bash
npm install && npm run seed && npm start    # http://localhost:3000
```
