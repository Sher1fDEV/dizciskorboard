# DIZCI SKOR

Twitch yayınlarına özel futbol scoreboard overlay'i. OBS'de tek **browser source** olarak çalışır, skoru API-Football'dan otomatik çeker, gol atıldığında fullscreen "GOOOL!" animasyonu oynar.

## Özellikler

- **Glass Premium** tasarım (yarı saydam cam, takım rengi accent şeritler)
- **Çoklu API key** desteği — biri dolunca otomatik sıradakine geçer
- **Akıllı polling** — maç dakikasına göre dinamik, admin panelden ayarlanabilir
- **Gol animasyonu** — fullscreen "GOOOL!" + skor flip, takım renginde
- **Manuel kontrol** — kota dolarsa veya API sorun çıkarırsa yedek
- **Transparent** sayfa → OBS browser source için hazır

## Kurulum (Lokal)

```bash
npm install
cp .env.example .env
# .env içine API_FOOTBALL_KEYS=k1,k2 yaz (api-sports.io'dan al)
npm run dev
```

Aç:
- Kontrol paneli: <http://localhost:3000/admin>
- Overlay (OBS için): <http://localhost:3000/overlay>

## OBS Kurulumu

1. **Sources → +** → **Browser**
2. URL: `http://localhost:3000/overlay` (lokal) veya Railway URL'in
3. Width: **1920**, Height: **1080**
4. "Shutdown source when not visible" **kapalı**, "Refresh browser when scene becomes active" **kapalı**
5. Scoreboard otomatik olarak sağ üste yerleşir. Konum değiştirmek için transform kullan.
6. Demo: `http://localhost:3000/overlay?demo=1` → gol animasyonu açılışta oynar.

## Railway Deploy

1. GitHub'a push et
2. [railway.app](https://railway.app) → **New Project** → **Deploy from GitHub**
3. **Variables** sekmesinden `API_FOOTBALL_KEYS` ekle (virgülle ayır)
4. Deploy sonrası URL: `https://<app>.up.railway.app` — `/overlay` OBS'e verilir, `/admin` yönetim.

## Kullanım

1. `/admin` aç.
2. [api-sports.io dashboard](https://dashboard.api-football.com)'undan maç fixture ID'sini kopyala.
3. Fixture ID input'a yapıştır → **Başlat**.
4. OBS preview'da scoreboard canlı güncellenmeye başlar.
5. Polling aralıklarını beğenmiyorsan aşağıdaki tablodan saniye değerlerini değiştir → **Kaydet**.

## Notlar

- API-Football free tier: 100 req/gün/key. 3 key ile akıllı polling bir maça rahat yeter.
- Takım rengi mapping [team-colors.json](team-colors.json) içinde. Eksik takım eklemek için düzenle + redeploy.
- `config.json` ve `keys-state.json` diske yazılır (Railway ephemeral; bir sonraki deploy'da default'a döner — sorun yok, varsayılanlar makul).
