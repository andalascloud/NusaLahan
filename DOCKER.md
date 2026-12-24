# Menjalankan NusaLahan (PostgreSQL + PostGIS + Redis) dengan Docker Compose

## Persiapan
Salin `.env.example` menjadi `.env`, lalu isi minimal `POSTGRES_PASSWORD`.

```bash
cp .env.example .env
```

Opsional:
- Isi `ADMIN_EMAIL` dan `ADMIN_PASSWORD` (min. 8 karakter) untuk membuat akun Admin otomatis saat boot pertama.
- Jika dikosongkan, Anda dapat membuat akun Admin pertama langsung melalui formulir **Setup Akun Admin Pertama** pada modal **Masuk** di aplikasi. Formulir akan otomatis terkunci setelah satu Admin terdaftar.

## Menjalankan Stack Lengkap
```bash
docker compose up -d --build
```

Layanan yang berjalan otomatis:
- **App (`nusalahan-app`)**: `http://localhost:3000` (healthcheck: `/api/health`). Mendukung import streaming `.osm.pbf` hingga **500 MB** (`NODE_OPTIONS="--max-old-space-size=2048"`, timeout unggah 10 menit).
- **PostgreSQL 16 + PostGIS 3.4 (`nusalahan-postgres`)**: port `5432` dengan ekstensi `postgis`, indeks spasial `GiST`, migrasi skema & seed katalog otomatis, serta endpoint vector tile MVT `/api/tiles/:projectId/{z}/{x}/{y}.pbf`.
- **Redis 7 (`nusalahan-redis`)**: port `6379` untuk cache biner tile MVT, cache katalog JSON, dan invalidasi otomatis berbasis versi setiap ada mutasi data.

## Menjalankan dengan Reverse Proxy & HTTPS (Opsional)
```bash
DOMAIN=domain-anda.com docker compose --profile proxy up -d --build
```

## Import Data OSM.PBF Besar via `osm2pgsql` (Luar Container)
Untuk file `.osm.pbf` berskala provinsi/pulau (> 500 MB), import langsung ke database PostGIS `nusalahan-postgres` tanpa melalui browser:

```bash
docker run --rm --network nusalahan_default \
  -e PGPASSWORD="$POSTGRES_PASSWORD" \
  -v "$PWD:/data" \
  iboates/osm2pgsql:latest \
  osm2pgsql -c -d nusalahan -U nusalahan -H postgres -P 5432 \
  --slim --drop /data/wilayah.osm.pbf
```

Server tile MVT (`/api/tiles/:projectId/{z}/{x}/{y}.pbf`) akan otomatis mendeteksi tabel `planet_osm_line`, `planet_osm_polygon`, dan `planet_osm_point` (cache deteksi 30 detik) serta menampilkannya untuk **semua proyek dan cluster** lengkap dengan label nama jalan (font lokal offline di `public/fonts/`).

## Perintah Pemeriksaan
```bash
docker compose ps
docker compose logs -f app postgres redis
curl -s http://localhost:3000/api/health
curl -s http://localhost:3000/api/layers/external-status
docker compose down
```
