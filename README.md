# Clubbox Studio Pro V3.1

**Clubhouse için masaüstü ses stüdyosu — sosyal ses, gelişmiş dinleme ve yayın araçları.**

[![Studio Pro branch](https://img.shields.io/badge/branch-studio--pro--v3-28654b)](https://github.com/yusufsahin/clubbox/tree/feature/studio-pro-v3) [![Preview](https://img.shields.io/badge/status-preview-8a692f)](https://github.com/yusufsahin/clubbox/releases)

Clubbox'ın mevcut sosyal ses deneyimini koruyan, oda arayüzünü ve yerel stüdyo araçlarını genişleten geliştirme dalı. Temel uygulama sürümü **2.4.14**, arayüz ve özellik paketi **Studio Pro V3.1**. Bu dal henüz kararlı ana sürüm değildir.

> Clubbox resmi bir Clubhouse istemcisi değildir; Clubhouse veya Clubdeck ile bağlantılı değildir. Kullanım ve kayıt işlemleri ilgili platform kuralları, kişisel gizlilik ve katılımcı izinlerine tabidir. Ana proje ve özgün dokümantasyon: [yusufsahin/clubbox — main](https://github.com/yusufsahin/clubbox/tree/main).

## Ekran görüntüleri

### Koridor / Hallway

![Clubbox V3 açık tema, oda listesi ve filtre paneli](docs/studio-pro/screenshots/hallway-light.png)

### Oda, sahne ve el kaldırma

![Clubbox V3.1 koyu tema, moderatörler, konuşmacılar, kalkan eller ve sohbet](docs/studio-pro/screenshots/stage-dark.png)

<details>
<summary>Diğer tema görünümleri</summary>

![Koyu tema koridor](docs/studio-pro/screenshots/hallway-dark.png)

![Açık tema sahne](docs/studio-pro/screenshots/stage-light.png)

</details>

Görseller, V3/V3.1 uygulama şablonlarının Chromium üzerinde kurgusal Sandbox oda verileriyle alınan önizlemeleridir. Gerçek Clubhouse hesabı veya birleşim sonrası native kurulum ekranı değildir.

## İndir ve kur

[GitHub Releases](https://github.com/yusufsahin/clubbox/releases) bölümünde **Studio Pro V3.1** olarak etiketlenmiş bir ön sürüm varsa onun Assets bölümünü kullan. Ana sürümün dosyaları Studio Pro dalını içermek zorunda değildir.

| Platform | Hedef kurulum paketi |
| --- | --- |
| Windows x64 | `.exe` — adım adım NSIS yükleyicisi |
| macOS Apple Silicon | `.dmg` — arm64 |
| macOS Intel | `.dmg` — x64 |

Bu dal için yeni kurulum paketlerinin yayımlanması henüz doğrulanmamıştır. Önceki private preview paketleri Phase 32 ile birleştirilen bu dalın birebir derlemesi olarak kabul edilmez. İmzalama, notarizasyon, güvenlik incelemesi ve gerçek cihaz kabulü tamamlanmadan paketleri kararlı dağıtım olarak değerlendirmeyin. İşletim sisteminin güvenlik korumalarını devre dışı bırakmayın.

## Neler değişti?

- Clubhouse'a yakın sıcak açık tema ve grafit/yeşil koyu tema.
- Koridor, oda kartları, filtreler, sahne, sohbet ve kalıcı oda kontrol çubuğu.
- Moderatör, konuşmacı, kalkan el ve dinleyici grupları; el kaldırma/indirme ve davet akışı.
- Sayfa/oda geçişleri ve etkileşim animasyonları; azaltılmış hareket desteği.
- Yedi bölümlü Studio çalışma alanı: Dinleme, Mikrofon, Ses işleme, Yönlendirme, Kayıt, Teşhis ve Performans.
- Mevcut Clubbox API, Agora RTC, mesajlaşma ve oda yönetimi üzerine genişletmeler.

### Studio Pro özellikleri

| Kod | Özellik | Kapsam |
| --- | --- | --- |
| 001 | Konuşmacıya odaklanma | Kişisel dinleme miksinde diğer sesleri azaltır. |
| 002 | Adaptif dinleme | Yüksek sesleri yerel olarak dengeler. |
| 003 | Mikrofon kalibrasyonu | Kısa ölçüm ve ses seviyesi önerileri. |
| 004 | Audio Doctor | Ses ve bağlantı durumlarının teşhisi. |
| 005 | Üç bant EQ | Yerel dinleme frekans kontrolü. |
| 006 | Compressor | Yerel dinleme dinamik kontrolü. |
| 007 | Ses profilleri | Kişisel ayarların saklanması. |
| 008 | Stereo genişliği | Yerel stereo miks kontrolü. |
| 009 | Disk tabanlı kayıt | Mevcut kayıt motoruna disk yazma desteği. |
| 010 | Flight Recorder | İsteğe bağlı, sınırlı teşhis örnekleri. |
| 016 | DSP ön kontrolü | Yayın hazırlığı ve yerel test; canlı DSP henüz yok. |
| 017 | Voice Optimizer | Ölçüme dayalı, kullanıcı onaylı profil önerisi. |
| 018 | Noise Gate | AudioWorklet tabanlı dinamik azaltma algoritması. |
| 019 | De-Esser | Yüksek frekans azaltma algoritması. |
| 020 | Peak Protection | Örnekler arası tepe tahmini; sertifikalı true-peak limiter değil. |
| 021 | Ducking Pro | Konuşma sırasında harici sesi ayarlanabilir azaltma. |
| 022 | Ses yönlendirme | Mevcut harici kaynak kontrollerinin genişletilmesi. |
| 023 | Çok kanallı kayıt beta | İzinli ayrı uzak ses kanalları; en fazla 4 kanal, 60 saniye, 16 MiB. |
| 024 | Studio Presets | Hazır ve kişisel işleme profilleri. |
| 025 | Audio Benchmark | Sentetik çevrimdışı DSP ölçümü. |

Noise Gate, De-Esser ve Peak Protection'ın gerçek Agora mikrofon yayın yoluna bağlandığı iddia edilmez. Yerel AudioWorklet testi, karşı istemcinin işlenmiş sesi aldığını kanıtlamaz. Ayrı konuşmacı kaydında izin ve katılımcı durumu değişirse kayıt durdurulur/iptal edilir; yalnızca izinli odalarda kullanın.

## Kaynak koddan çalıştırma

Node.js 24.x (en az 24.15.0; alternatif 22.x en az 22.22.2), Git ve internet gerekir. Projenin runtime denetimi ve kilit dosyası esas alınır.

### Windows — PowerShell

```powershell
git clone --branch feature/studio-pro-v3 --single-branch https://github.com/yusufsahin/clubbox.git clubbox-studio-pro
Set-Location clubbox-studio-pro
npm.cmd run runtime:check
npm.cmd ci
npm.cmd run build
```

Sandbox ile ilk deneme:

```powershell
$env:CLUBBOX_FORCE_SANDBOX = "1"
$env:CLUBBOX_USER_DATA = "$HOME\clubbox-v3-sandbox-data"
npm.cmd run desktop:preview
```

Uygulamayı kapatıp gerçek Clubhouse oturumuyla denemek için:

```powershell
Remove-Item Env:CLUBBOX_FORCE_SANDBOX -ErrorAction SilentlyContinue
$env:CLUBBOX_USER_DATA = "$HOME\clubbox-v3-live-data"
npm.cmd run desktop:preview
```

### macOS — Terminal

```bash
git clone --branch feature/studio-pro-v3 --single-branch https://github.com/yusufsahin/clubbox.git clubbox-studio-pro
cd clubbox-studio-pro
npm run runtime:check
npm ci
npm run build
```

Sandbox:

```bash
CLUBBOX_FORCE_SANDBOX=1 CLUBBOX_USER_DATA="$HOME/clubbox-v3-sandbox-data" npm run desktop:preview
```

Live Mode (uygulamayı önce kapat):

```bash
unset CLUBBOX_FORCE_SANDBOX
CLUBBOX_USER_DATA="$HOME/clubbox-v3-live-data" npm run desktop:preview
```

Mevcut Clubhouse giriş akışı üzerinden kendi hesabınızla oturum açın. Sandbox verileri gerçek hesaptan ayrıdır. Gerçek giriş ve canlı oda davranışı ayrıca doğrulanmalıdır.

## Test etme

Önce Sandbox ortamında aşağıdaki akışları deneyin:

| Senaryo | Beklenen sonuç |
| --- | --- |
| Koridor ve filtreler | Oda kartları, filtreler ve temalar doğru görünür. |
| Dinleyici olarak odaya giriş | El kaldırma düğmesi görünür; el kaldır/indir durumu senkron kalır. |
| Oda geçişi | Eski odanın el isteği yeni odaya taşınmaz. |
| Sahne ve mikrofon | Moderatör/konuşmacı/dinleyici ayrımı; mikrofon butonu ve profil durumu uyumlu. |
| Studio sekmeleri | Ayar taslağı ve benchmark sonucu sekme değiştirilirken korunur. |
| Dinleme profili | Focus, EQ ve adaptif ses sadece kişisel dinleme miksini etkiler. |
| Kalibrasyon | Mikrofon izni ve örnek ölçüm; öneri onaysız uygulanmaz. |
| Benchmark | Worklet etkin, RMS sessiz değil, clipping sıfır; hata olursa açık durum mesajı. |
| Kayıt | İzin yoksa başlatılmaz; beta sınırları ve iptal davranışı korunur. |
| Erişilebilirlik | Dar pencere, klavye ve reduced-motion tercihi. |

Otomatik kabul (macOS; Windows'ta `npm.cmd` ve `npx.cmd` kullanın):

```bash
npm run lint
npm test
npm run build
npx --no-install playwright test \
  tests/e2e/room-motion.spec.ts \
  tests/e2e/mic-toggle.spec.ts \
  tests/e2e/v3-layout.spec.ts \
  tests/e2e/studio-pro.spec.ts \
  tests/e2e/room-bar-layout.spec.ts
```

V3.1 geliştirme sürümünün son paylaşılan Mac kabul sonuçları: **197/197 BDD senaryosu**, **1141/1141 adım**, **13/13 Electron testi**, traceability 0 hata/uyarı ve başarılı build. Phase 32 birleştirmesinin ve yeni paketlerin test kayıtları ayrıca kontrol edilmelidir. Private preview için Windows x64 ve macOS arm64 CI paketleme görevleri başarılı olarak raporlanmıştır; bu, yeni branch'in kurulum kabulü değildir.

Gerçek oda testi için iki izinli istemci kullanın: giriş, oda açma/katılma, mikrofon açma/kapatma, el kaldırma, moderatör daveti, bağlantı kesilip geri gelme, sesin karşı istemcide duyulması ve yalnızca izinle kayıt. Başarılı Sandbox testleri gerçek RTC aktarımının garantisi değildir. Önceden raporlanan npm güvenlik bulguları da ayrıca incelenmelidir.

## Teknik yapı ve katkı

Electron · TypeScript · Vite · Web Audio API / AudioWorklet · Agora RTC · Playwright · Cucumber.

Bu geliştirme dalı, Yusuf Şahin'in Clubbox projesi üzerine katkı olarak hazırlanmıştır. Ana projeye birleştirme proje sahibinin inceleme ve onayına tabidir. Özgün API referansı, kısayollar, geliştirici notları ve mevcut proje bilgileri için [ana dalın README dosyasına](https://github.com/yusufsahin/clubbox/blob/main/README.md) bakın.

Hata bildirirken işletim sistemi, işlemci mimarisi, commit SHA, Sandbox/Live durumu, tekrar adımları ve kişisel veri içermeyen log parçalarını paylaşın. Oturum belirteci, çerez, telefon numarası, özel mesaj veya kayıt dosyası paylaşmayın.
