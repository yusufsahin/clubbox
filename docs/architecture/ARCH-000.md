---
report_id: CLUBBOX-ARCH-000
schema_version: 1.0
report_type: static_architecture_review
report_format: workstation_diagnostic_export
target: clubbox
release: v2.4.14
commit: aefa9ea380afe1430d5ed5731113cf0799ca9bee
source_sha256: f4389ffb837ee41f1e2cc795479f11defa67471c2c727d56fb9e84862dc8fe2b
source_integrity: verified
source_files: 330
source_environment: macOS 26.6.1 / arm64
source_node: 22.20.0
source_npm: 10.9.3
analysis_model_execution: not_run
requested_model_profiles:
  architecture: DeepSeek-R1
  code_review: Qwen2.5-Coder
baseline_test_origin: supplied_local_test_logs
live_validation: not_run
benchmark_execution: not_run
findings: 16
status: review_complete_validation_pending
---

# CLUBBOX // ARCH-000

`STATIC ANALYSIS REPORT` · `v2.4.14` · `29 DEC 2026`

```text
[ARCH-000] SOURCE ARCHIVE           PASS
[ARCH-000] SHA256 VERIFICATION      PASS
[ARCH-000] ARCHIVE INTEGRITY        PASS
[ARCH-000] SOURCE INVENTORY         330 tracked archive files
[ARCH-000] COMMIT                   aefa9ea
[ARCH-000] BASELINE LOGS             IMPORTED
[ARCH-000] ARCHITECTURE REVIEW       DOCUMENTED
[ARCH-000] SOURCE FINDINGS          16
[ARCH-000] DEEPSEEK-R1 INFERENCE     NOT RUN
[ARCH-000] QWEN2.5-CODER INFERENCE   NOT RUN
[ARCH-000] LIVE / BENCHMARK TESTS    NOT RUN
[ARCH-000] RESULT                   REVIEW COMPLETE / VALIDATION PENDING
```

## Execution manifest

| Stage | Input / purpose | State |
|---|---|---|
| 01 — Intake | Kaynak ZIP, commit, SHA-256, yerel test ve audit raporları | Verified / imported |
| 02 — Architecture | Oda yaşam döngüsü, bağımlılık yönü, ses yolları, kaynak sahipliği | Documented |
| 03 — Source review | Dosya/satır referansları, hata senaryoları, düzeltme sözleşmeleri | Documented |
| 04 — Synthesis | Önceliklendirme, geçiş sırası, kabul kriterleri | Documented |
| 05 — Runtime validation | Canlı RTC, uzun kayıt, paket ve benchmark testleri | Not run |

**Provenance:** Kaynak ortamı bilgileri gönderilen arşivden alınmıştır. Rapor workstation teşhis çıktısı biçiminde düzenlenmiştir; listelenen yerel modeller yürütülmemiştir. Model çıktısı veya gerçek çok-modelli inference çalıştırma kaydı değildir. PASS işaretleri yalnızca doğrulanan arşiv kontrollerine aittir; yerel test sonuçları içe aktarılmıştır.

## 0. Yönetici özeti

Clubbox'ın temel problemi teknoloji seçimi değildir. Electron, TypeScript, Agora ve Web Audio mevcut ürün için anlamlı seçimlerdir. Asıl konu, uygulamanın büyümesiyle birlikte oda yaşam döngüsü, kullanıcı arayüzü, ağ bağlantısı, ses yönlendirmesi ve kaynak yönetiminin birbirinden bağımsız geliştirilebilmesini sağlamaktır.

Bu incelemenin en önemli üç sonucu:

1. **Test edilen oda yaşam döngüsü ile üretimde çalışan oda yönetimi aynı yürütme yolu değildir.** Mevcut testler değerli olsa da tek başlarına gerçek masaüstü davranışının tamamını garanti etmez.
2. **Kişisel dinleme ayarı kayıt miksajını da değiştirir.** Bu, yeni nesil kişiselleştirilmiş dinleme özellikleri için doğrudan bir mimari engeldir.
3. **Uzun süreli kayıt ve teşhis verisi yönetimi sınırlandırılmış bir kaynak bütçesine sahip değildir.** Uygulamanın saatlerce açık kaldığı kullanım senaryolarında bunun etkisi ölçülmelidir.

Öneri: çalışan istemciyi yeniden keşfetmek veya tüm kaynakları tek PR'da taşımak yerine, davranışı testlerle sabitleyip oda ve ses çekirdeklerini aşamalı olarak yeniden yapılandırmak. Kullanıcının hissedeceği ilk sonuçlar güvenilir ses, bağımsız dinleme kontrolü ve anlaşılır hata teşhisi olmalıdır.

## 1. İnceleme kapsamı ve doğrulanmış başlangıç noktası

| Ölçüm | Sonuç | Kanıt |
|---|---:|---|
| Kaynak sürümü | 2.4.14 | `package.json:7` |
| TypeScript/CJS satırları | 29.022 | Önceki kaynak envanteri; yorum ve boş satırlar dahil |
| Electron/CJS birim testleri | 53/53 | `tests.txt` |
| TypeScript birim testleri | 266/266 | `tests.txt` |
| BDD senaryoları | 197/197 | `tests.txt` |
| BDD adımları | 1.141/1.141 | `tests.txt` |
| Traceability | 0 hata, 0 uyarı | `tests.txt` |
| ESLint | Başarılı | `lint.txt` |
| API dokümantasyon kontrolü | Atlandı | `lint.txt`: yerel capture yok |
| Tam npm audit | 27 (2 kritik, 8 yüksek, 17 orta) | `full-audit.json` |
| Production npm audit | 2 yüksek | `production-audit.json` |
| Node / npm | 22.20.0 / 10.9.3 | `environment.txt` |
| Sistem | macOS 26.6.1 / arm64 | `environment.txt` |

İç kaynak ZIP dosyasının hesaplanan SHA-256 değeri kontrol dosyasıyla eşleşmektedir:

```text
f4389ffb837ee41f1e2cc795479f11defa67471c2c727d56fb9e84862dc8fe2b
```

**Sınırlar:** Bu değer bütünlüğü doğrular, yayıncının kriptografik imzası değildir. Test sonuçları geliştiricinin gönderdiği yerel çıktılardır; bu inceleme sırasında yeniden çalıştırılmamıştır. Gerçek oda, OTP teslimatı, farklı cihazlar, paketlenmiş uygulama ve uzun süreli çalışma testleri yeniden yapılmamıştır. Güvenlik bulguları tam penetrasyon testi değildir. Audit sayıları arşivin alındığı andaki durumu gösterir, güncel güvenlik veritabanı sorgusu değildir.

## 2. Bulguların öncelik tablosu

P0: dağıtım öncesi değerlendirilmesi gereken güvenlik/temel işleyiş; P1: yüksek etkili ürün ve mimari borç; P2: planlı iyileştirme. Öncelik, CVSS skoru veya doğrulanmış istismar derecesi değildir.

| ID | Öncelik | Bulgu | Kanıt durumu |
|---|---|---|---|
| CBX-01 | P1 | Oda yaşam döngüsünde iki yürütme yolu | Kodda doğrulandı |
| CBX-02 | P1 | Merkezi uygulama sınıfı ve prototype wiring | Kodda doğrulandı |
| CBX-03 | P1 | Dinleme / kayıt gain bağlantısı | Kodda doğrulandı; ses testi gerekli |
| CBX-04 | P1 | Bellekte biriken kayıt parçaları | Kodda doğrulandı; bellek ölçümü gerekli |
| CBX-05 | P1 | Kayıt yaşam döngüsünün örtük durumları | Kodda doğrulandı; yarış testi gerekli |
| CBX-06 | P1 | Sınırsız bellek içi API Health geçmişi | Kodda doğrulandı |
| CBX-07 | P1 | Sağlık raporunda serbest hata metni | Potansiyel gizlilik riski; gerçek sızıntı görülmedi |
| CBX-08 | P2 | Eksik RTC verisinin sıfıra dönüştürülmesi | Kodda doğrulandı |
| CBX-09 | P0 | Bağımlılık ve paketlenmiş runtime uyarıları | Arşiv audit verisi; erişilebilirlik analizi gerekli |
| CBX-10 | P2 | Node sürümü sözleşmesinin eksikliği | Kod ve önceki kurulum logu |
| CBX-11 | P1 | TypeScript strict kontrolünün kapalı olması | Kodda doğrulandı |
| CBX-12 | P1 | Test/dağıtım kalite kapılarının ayrışması | Kod ve raporda doğrulandı |
| CBX-13 | P1 | Giriş aşamalarında teşhis belirsizliği | Önceki canlı log ve kaynak kod |
| CBX-14 | P2 | Üretim paketleme yolunun taşınabilirliği | Kodda doğrulandı |
| CBX-15 | P2 | Oturum kaynaklarının merkezi sahipliği | Mimari risk; ölçüm gerekli |
| CBX-16 | P1 | Ses işlemeye yönelik izin sınırlarının genişletilebilirliği | Mevcut kontroller doğrulandı; V2 tasarım gereksinimi |

---

# PART I — Architecture Review
### STAGE 02 / SYSTEM ARCHITECTURE & ROOT CAUSE ANALYSIS

## 3. Mevcut sistem (AS-IS)

```mermaid
flowchart TD
    UI[Renderer / ClubboxApp] --> C[Prototype'a bağlanan controller'lar]
    C --> A[ClubhouseApiClient]
    C --> V[AgoraVoiceEngine]
    C --> W[AudioEngine]
    A --> I[Electron IPC]
    I --> M[Electron main process]
    M --> CH[Clubhouse web oturumu ve API]
    M --> PN[PubNub olayları]
    V --> AG[Agora RTC]
    V --> W
    W --> O[Dinleme / yayın / kayıt]
    T[BDD ve birim testleri] --> R[RoomSessionController]
    R --> S[Saf domain state machine]
    R --> E[RoomEffectRunner]
```

Clubhouse, sosyal kimliği ve oda yetkilerini yönetir. Agora canlı medya taşır; PubNub gerçek zamanlı oda olaylarını taşır. Clubbox bu sistemler arasındaki yaşam döngüsünü, kullanıcının arayüzünü ve yerel ses işleme grafiğini kontrol eder. Bu nedenle platformun desteklemediği işlemleri arayüz tasarımıyla varmış gibi göstermek mümkün değildir. Yeni özellikler mevcut yetki ve platform kurallarını korumalıdır.

Uygulama çekirdeğinde sorumlulukların yoğunlaştığı dosyalar:

| Dosya | Satır |
|---|---:|
| `src/app/clubboxApp.ts` | 2.521 |
| `electron/main.cjs` | 1.767 |
| `src/api/client.ts` | 1.554 |
| `src/audio/audioEngine.ts` | 1.553 |
| `src/audio/agoraVoice.ts` | 1.445 |
| `src/app/roomCtl.ts` | 1.227 |
| Toplam | 10.067 (~%34,7) |

Satır sayısı tek başına kalite problemi değildir. Fakat sorumlulukların aynı nesne ve yaşam döngüsünde toplanması, değişikliklerin etkisini sınırlandırmayı zorlaştırır.

## 4. CBX-01 — Oda motoru: test edilen davranış ve gerçek uygulama

**Kanıt:** `src/api/roomSession.ts:31–34, 48–78, 96–106`; `features/support/world.ts`, `features/support/hooks.ts`; `src/app/clubboxApp.ts:164`; `src/app/roomCtl.ts:757–815, 969–1008`.

`RoomSessionController`, doğrudan yorumunda BDD ve testler için saf durum makinesinin imperative adapter'ı olduğunu söyler. `nextRoomSession()` üzerinden durumu değiştirir ve `RoomEffectRunner` ile etkileri yürütür. Buna karşılık renderer oda giriş ve çıkışını büyük ölçüde `roomCtl.ts` içindeki bağımsız akışlarla yürütür; generation guard, currentChannel, Agora ve PubNub koordinasyonu burada yapılır.

**Kök neden:** Durum makinesi tüm gerçek oda komutlarının tek sahibi haline gelmemiştir. Ortak guard ve yardımcı fonksiyonlar olsa bile iki orkestrasyon yolu bulunmaktadır.

**Kullanıcı etkisi:** Hızlı oda değiştirme, bağlantı kopması, konuşmacı daveti veya odadan çıkma sırasında gecikmiş olaylar, test modelinde başarılı olup gerçek uygulamada farklı davranabilir. Mevcut guard'lar bu riski azaltır; gözlemlenmiş bir yarış hatası iddia edilmiyor.

**Öneri:** UI yalnızca komut oluştursun. Tek domain reducer, tek effect yürütücüsü ve oturum kapsamlı bir kaynak sahibi gerçek renderer ile BDD tarafından ortak kullanılsın. `JOIN_REQUESTED`, `JOIN_CONFIRMED`, `LEAVE_REQUESTED`, `RTC_DISCONNECTED` gibi olaylar generation bilgisi taşısın. Geçersiz eski oturum sonuçları yeni state'e uygulanmasın.

**Kabul kriteri:** Gerçek renderer adaptörüyle A odasına giriş sürerken B odasına geçme, geç A yanıtı, PubNub kopması ve çıkış senaryoları otomatik test edilsin. Aynı anda yalnızca bir etkin RTC/oda oturumu ve presence zamanlayıcısı bulunduğu doğrulansın. Eski BDD senaryoları korunmalı.

## 5. CBX-02 — Fiziksel modülerleşme, davranışsal bağımlılıkları çözmüyor

**Kanıt:** `src/app/wireControllers.ts:10–19`, `src/app/clubboxApp.ts:264–273, 295–325, 2521`; `src/api/client.ts:1554`, `src/audio/audioEngine.ts:1553`, `src/audio/agoraVoice.ts:1445`.

`wireAppControllers()` yedi controller'ı `ClubboxApp.prototype` üzerine bağlar. API ve ses motorları modül seviyesinde singleton olarak oluşturulur. Bu mevcut kodu organize etmek açısından kullanışlıdır ancak controller'ları bağımsız servisler yapmaz; çok sayıda iş aynı uygulama nesnesinin alanlarını paylaşır.

**Kök neden:** State'in sahipliği ile UI'nin sahipliği ayrıştırılmamış; bağımlılıklar yapıcı fonksiyon üzerinden açıkça verilmek yerine ortak nesne ve singleton'lar üzerinden erişilebilir.

**Öneri:** Küçük, tip güvenli portlar tanımlansın. Composition root bağımlılıkları oluştursun. Oda controller'ı ses cihazı ayarlarını veya DOM referanslarını bilmesin. Bir global event bus üzerinden her şeyi birbirine bağlamak yerine, iş alanlarına özgü komutlar ve sınırlı olaylar tercih edilsin.

**Kabul kriteri:** Oda çekirdeği DOM/Electron olmadan test edilebilsin. UI render işlemleri state snapshot'ını okuyabilsin; doğrudan API veya audio graph değişikliği yapmasın. Mevcut controller'lar uyumluluk adaptörüyle kademeli taşınsın.

## 6. CBX-03 — Dinleme ile kayıt aynı gain yolunu kullanıyor

**Kanıt:** `src/audio/audioEngine.ts:471–491, 567–585, 627–629`.

```ts
source.connect(gain);
gain.connect(this.recordMix!);
// ... aynı gain dinleme yoluna da bağlanıyor
```

`setRemoteVolume()` ve `setRoomHeard()` aynı gain düğümünü değiştiriyor. `heardGain()` odanın kişisel dinlemesi kapalıysa sıfır döndürüyor. Kaydın stereo konumlandırmadan bağımsız olması sağlanmış, fakat dinleme ses seviyesinden bağımsızlığı sağlanmamış.

**Kullanıcı etkisi:** Kullanıcı bir konuşmacıyı daha az duymak isterken izinli kayıt miksajını da farkında olmadan değiştirebilir. Bu, podcast ve profesyonel yayın kullanımı için önemli bir semantik sorundur. Kayıt davranışının böyle olması özellikle isteniyorsa seçenek olarak korunmalıdır.

**Hedef:** İki ayrı gain/bus. Varsayılan olarak kişisel dinleme kayıt ve yayın yolunu değiştirmesin. İzinli kayıtta konuşmacı seviyesini değiştirmek ayrı ve açık bir kontrol olsun.

```mermaid
flowchart LR
    R[Remote audio track] --> L[Listening gain / pan / adaptive DSP]
    R --> C[Recording gain / permission gate]
    L --> M[Monitor bus]
    C --> O[Recording bus]
```

**Kabul kriteri:** Sentetik ses kaynağında dinleme gain'i 1'den 0'a inerken kayıt bus'ı değişmemeli; kullanıcı kaydı özellikle susturursa kayıt bus'ı değişmeli. Uzak konuşmacılar broadcast bus'a bağlanmamalı. Oda çıkışında iki dal da temizlenmeli.

## 7. CBX-04 / CBX-05 — Kayıt kaynak bütçesi ve yaşam döngüsü

**Kanıt:** `src/audio/audioEngine.ts:1494–1539`; `src/app/clubboxApp.ts:374–376`; `src/app/roomCtl.ts:660–681, 986`.

Mevcut `MediaRecorder` her 250 ms'de bir veri üretir; `recordedChunks` dizisine eklenir. Durdurma sırasında tüm parçalardan Blob oluşturulur. Parçalar kayıt süresine bağlı birikir; `isRecording` durumu `onstop` callback'inde değiştirilir. Bu yaklaşım kısa kayıt için makuldür ancak saatlerce açık kalan bir stüdyo için sınırları belirlenmelidir.

**Riskler:** Kayıt süresiyle artan bellek/disk önbelleği baskısı; çökme halinde tamamlanmamış kaydın kurtarılamaması; tekrarlanan stop/start komutlarında örtük asenkron durumlar. Blob'ların gerçek RAM tüketimi Chromium uygulamasına bağlıdır; bu bir ölçülmüş bellek sızıntısı değildir.

**Örnek kapasite hesabı:** 96 kbps sabit kodlanmış veri varsayılırsa 4 saatlik kayıt yaklaşık 173 MB veri üretir (container overhead hariç). Bu bir Clubbox benchmark sonucu değildir.

**Yeni kayıt modeli:** `idle → starting → recording → stopping → finalized | failed`. Tek kayıt kimliği, sıralı chunk yazımı, sınırlı kuyruk, disk dolu/hata durumu, dosya finalize ve kontrollü iptal. Electron tarafında kullanıcı seçimiyle açılan dosya hedefi; renderer'a genel dosya sistemi erişimi verilmemeli. MediaRecorder segmentlerinin bağımsız oynatılabilir dosyalar olduğu varsayılmamalı; seçilen format için finalize ve kurtarma test edilmeli.

**Kabul kriteri:** 4 saatlik sentetik kayıt testinde kuyruk sınırı aşılmasın; çıktı oynatılabilsin. Disk dolması ve uygulama kapanması için anlaşılır hata gösterilsin. Tekrarlı start/stop, oda çıkışı ve izin iptali test edilsin. Kullanıcının kayıt tercihi ile platformun gerekli izinleri her zaman korunsun.

## 8. CBX-15 — Oturum kaynaklarının sahipliği

**Kanıt:** `src/app/clubboxApp.ts:264–273, 304–325`; `src/app/roomCtl.ts:969–1008`; `src/audio/audioEngine.ts:494–508, 1541–1545`.

Mevcut kodda temizleme fonksiyonları ve abonelik iptal callback'leri bulunuyor. Bu olumlu. Ancak uygulama yaşam döngüsü, oda yaşam döngüsü, ses cihazı ve kayıt yaşam döngüsü farklı kapsamlar olarak açıkça ifade edilirse yeni özellik eklemek kolaylaşır.

**Öneri:** ApplicationScope, RoomScope ve RecordingScope gibi kaynak sahipleri. Her kaynak tek kapsamda kaydedilir, kapsam kapandığında idempotent olarak temizlenir. Timer, listener, abort controller, audio node ve worker'lar için açık sözleşmeler oluşturulur. Global singleton'lar bir seferde kaldırılmak zorunda değildir.

**Kabul kriteri:** 100 sentetik join/leave sonrasında aktif timer, abonelik ve ses düğümü sayısı başlangıç seviyesine dönmeli. Bellek trendi ve GC sonrası değerler ayrıca ölçülmeli. Mevcut bir sızıntının kanıtlandığı anlamına gelmez.

## 9. Hedef mimari (TO-BE)

```mermaid
flowchart TD
    UI[Presentation / kullanıcı komutları] --> K[Application kernel / typed state]
    K --> S[Session engine / tek reducer]
    K --> A[Audio engine / graph ve routing]
    K --> H[Reliability / bounded diagnostics]
    K --> P[Permission policy]
    S --> C[Clubhouse provider port]
    S --> R[RTC provider port]
    S --> E[Realtime provider port]
    A --> R
    A --> M[Monitor bus]
    A --> B[Broadcast bus]
    A --> REC[Recording bus]
    A --> AI[Opt-in local AI worker]
    P --> REC
    P --> AI
    H --> UI
```

**Bağımlılık kuralı:** Domain katmanı UI, Electron ve Agora SDK'sını import etmemeli. Provider adaptörleri dış hizmetlerin farklı davranışlarını domain'e çevirmeli. Uygulama katmanı portları çağırmalı. UI, state'i tüketmeli. AudioWorklet ve AI worker'ı ana arayüzün zamanlamasından bağımsız olmalı.

**Teknoloji kararı:** Electron + TypeScript + Vite + Agora korunur. Web Audio mevcut ses grafiği için kullanılmaya devam edilir. Rust/WASM, Tauri, SQLite ve ek UI framework'leri sadece somut performans veya ürün ihtiyacı kanıtlanırsa değerlendirilir. Başlangıçta yeni dış bağımlılık eklemek şart değildir.

---

# PART II — Source Code & Implementation Review
### STAGE 03 / SOURCE REVIEW & REMEDIATION

## 10. CBX-06 — API Health Store için kapasite sınırı yok

**Kanıt:** `src/api/apiHealth.ts:36–56`; `src/api/client.ts:649–658, 695–701, 810–846`.

```ts
readonly failures: ApiHealthFailure[] = [];
readonly requestLog: RedactedRequestLogEntry[] = [];
// kayıtlar push ile ekleniyor; reset yalnızca failures dizisini temizliyor
```

Bellekte tutulan geçmiş sınırsızdır. Ayrıca getter'lar bütün dizileri kopyalar. Dosya tabanlı `api-log` için mevcut rotasyon mekanizması bu ayrı bellek içi store'un büyümesini otomatik sınırlandırmaz.

**Patch:** Kapasitesi yapılandırılabilir ring buffer; örneğin 200 hata ve 1.000 istek. İstek kanıtı üzerinden yapılan `promoteFromRequestLog()` işlemi için ayrı, endpoint bazlı özet indeks tutulmalı; eski kayıtların silinmesi bu işlevi sessizce bozmamalı. Reset semantiği açıkça ayrılmalı (`clearFailures`, `clearHistory`).

**Test:** 50.000 sentetik olay ekle; kapasite sabit, en güncel olaylar doğru sırada, kanıt indeksi ve kullanıcıya sunulan rapor tutarlı. Performans sonucu ölçülene kadar RAM kazanımı iddia edilmemeli.

## 11. CBX-07 — Sağlık raporunda serbest metin ve maskeleme sınırı

**Kanıt:** `src/api/apiHealth.ts:21–34, 48–51`; `src/api/client.ts:661–670, 717–733, 810–819, 953, 978`; `features/steps/api_health.steps.ts`.

Rapor fonksiyonu `failure.message` değerini doğrudan metne ekliyor. `reportLooksSafe()` basit bir regex kontrolü; `copyReport()` yolunda çağrıldığı görülmüyor. Bu helper testlerde kullanılıyor. Serbest metin dış kaynaktan veya istisna mesajından gelirse raporun güvenli olacağı garantilenemez.

**Öneri:** Serbest mesaj yerine izinli hata kategorisi ve yapılandırılmış, sınırlandırılmış alanlar. Rapor dışa aktarılırken ayrı sanitization katmanı. Hassas verinin ham biçimi telemetriye hiç girmemeli. Mevcut `electron/redact.cjs` ve disk log maskelemesi korunmalı.

**Test:** Sentetik e-posta, telefon ve sahte oturum bilgileri taşıyan hata nesnelerinin clipboard ve JSON raporuna geçmediği doğrulansın. Yalnızca test verileri kullanılmalı. Gerçek kullanıcı verisi sızıntısı bu incelemede doğrulanmamıştır.

## 12. CBX-08 — RTC istatistikleri: bilinmeyen değer sıfır olmamalı

**Kanıt:** `src/audio/agoraVoice.ts:1324–1372`; `src/app/settingsCtl.ts:498–513`; `src/ui/views/settings.ts:259–275`.

`getRtcSnapshot()` varsayılan RTT, bitrate ve süre değerlerini 0 yapıyor. SDK çağrıları hata verirse veya veri alanı mevcut değilse bu değer değişmiyor. UI bunları istatistik olarak alıyor.

**Kullanıcı etkisi:** Ölçülmeyen gecikme sıfır gecikme, ölçülmeyen kayıp sıfır kayıp gibi yorumlanabilir. Tersi yönde, gerçekten yayın yapılmayan bir durumda sıfır bitrate anlamlı olabilir. Bu iki durum ayrıştırılmalıdır.

Önerilen sözleşme (taslak):

```ts
type Measurement<T> =
  | { status: 'available'; value: T; measuredAt: number }
  | { status: 'unavailable' | 'stale' };
```

SDK birimleri kullanılan sürüm üzerinden doğrulanmalı. `NaN` ve sonsuz değerler de geçersiz ölçüm sayılmalı. UI'da `—` veya “Ölçülemiyor” gösterilmeli. Flight Recorder bu yapı üzerine kurulmalı; yeni bir RTC ölçüm motoru yazılması gerekmez.

**Test:** SDK exception, eksik alan, gerçek sıfır, geçersiz sayı ve stale veri ayrı senaryolar olmalı. Bağlantı iyi/kötü sınıflandırması veri yokken otomatik yapılmamalı.

## 13. CBX-09 — Bağımlılık güvenliği: production filtresi yeterli değil

**Kanıt:** Arşivdeki `full-audit.json`, `production-audit.json`, `dependencies.json`, `package-lock.json`; `package.json:44–59, 83–105`.

| Paket | Lockfile sürümü | Arşivdeki seviye | Değerlendirme |
|---|---|---|---|
| axios | 1.20.0 | High | Agora'nın transitif bağımlılığı |
| follow-redirects | 1.16.1 | High | Axios'un transitif bağımlılığı |
| electron | 44.7.0 | High | DevDependency olsa da dağıtılan runtime |
| vite | 8.3.4 | Critical | Geliştirme/derleme zinciri |
| cross-spawn | 7.0.6 | Critical | Audit zinciri ve kullanım yolu doğrulanmalı |
| @playwright/test | 1.55.0 | High | Test zinciri |
| tar | 7.5.22 | High | Paketleme/bağımlılık zinciri |
| undici | 7.30.0 | High | Kullanım ve dağıtım kapsamı ayrıştırılmalı |

Tablo seçilmiş paketleri gösterir; tam audit listesinin yerine geçmez. Lockfile'daki üst seviyedeki sürümler her transitif kopyayı temsil etmeyebilir. Audit uyarısının uygulamada gerçekten erişilebilir bir güvenlik açığı olduğunu kanıtlamaz. Özellikle Electron'un `devDependency` olması, kullanıcı cihazında çalışmadığı anlamına gelmez.

**Düzeltme planı:** Ayrı branch, advisory bazlı inceleme, güvenli sürüm ve semver uyumluluğu kontrolü, lockfile diff, temiz `npm ci`, unit/BDD/E2E, macOS ve Windows paket smoke testi. Agora ile birlikte gelen Axios güncellemesi özellikle RTC bağlantısı, mikrofon, müzik ve yeniden bağlanma davranışlarını bozmadığı doğrulanarak yapılmalı. Gerçek paket içeriği ve Electron binary sürümü ayrı envanterlenmeli.

**Yapılmaması gereken:** `npm audit fix --force` ile kontrolsüz yükseltme veya bir audit sayısını tek başına güvenlik garantisi olarak kullanma.

## 14. CBX-10 — Geliştirme runtime sözleşmesi

**Kanıt:** `package.json:1–10, 83–105` (engines tanımı yok); `environment.txt`; önceki `npm ci` logu.

Node 22.20.0 ile uygulama derlenmiş, fakat jsdom ve bazı ilişkili paketler daha yeni Node 22.22.2 veya uyumlu 24+ sürümü istemiştir. Başarılı derleme, tüm geliştirme araçlarının desteklenen bir ortamda çalıştığı anlamına gelmez.

**Öneri:** Tüm doğrudan ve transitif gereksinimlerle uyumlu, doğrulanmış Node sürümünü `.nvmrc` veya eşdeğeriyle sabitle; `engines` alanını ekle. CI aynı Node/npm sözleşmesini kullanmalı. Runtime değişikliği bağımlılık düzeltmeleriyle karışmadan ayrı commit olarak gözden geçirilmeli.

**Test:** Desteklenen Node sürümünde temiz kurulum, EBADENGINE yok, build ve testler başarılı. Kullanıcının sistem Node'unu zorla değiştirmeden proje kapsamlı sürüm yönetimi.

## 15. CBX-11 — TypeScript strict sözleşmesi

**Kanıt:** `tsconfig.json:1–25`. `strict`, `noImplicitAny`, `strictNullChecks` etkin değil; TypeScript kontrol kapsamı `src` ile sınırlı.

Özellikle oda veya cihaz kimliğinin boş olduğu, geçiş halindeki oturumun geçersiz olduğu durumlar compile-time seviyesinde daha iyi ifade edilebilir. `strict` etkinleştirmek tek başına runtime doğrulaması sağlamaz; IPC payload'ları ve dış API yanıtları ayrıca doğrulanmalıdır.

**Öneri:** Yeni çekirdek için ayrı strict tsconfig; sonra mevcut domain ve adapter dosyalarına yay. Discriminated union ile oda/recording durumlarını modelle. Önce tip sınırları, sonra legacy dosyalar. Bir anda bütün projeyi `as any` ile susturmak kabul edilmemeli.

**Test:** Yeni çekirdekte `tsc --noEmit` strict yapı ile geçmeli. Eski testler ve build bozulmamalı. Test dosyalarının tip kontrolü için uygun ayrı config değerlendirilmeli.

## 16. CBX-12 — Test sayısı ile gerçek dağıtım güvenilirliğini ayırma

**Kanıt:** `package.json:22–32`; `playwright.config.ts:1–9`; `tests/e2e/`; `tests.txt`, `lint.txt`.

319 birim testi ve 197 BDD senaryosu başarılı. Tema audit'i ve traceability de başarılı. Fakat `npm test` E2E komutlarını çalıştırmıyor, paketlenmiş Windows testi ayrı script, API docs check yerel capture olmadığında atlanıyor. Ayrıca CBX-01 nedeniyle bazı testler üretimdeki orkestrasyonla aynı yolu kullanmıyor.

**Öneri:** Test sonuçlarını `PASS / FAIL / SKIPPED / NOT RUN` olarak ayrı raporla. Release için build, lint, unit, BDD, E2E, paket smoke ve gerekli izinli canlı kabul testleri ayrı kapılar olmalı. Fixture temelli API sözleşme kontrolü ile canlı doğrulamayı birbirine karıştırma. E2E dosyaları mevcut; yeni test altyapısı sıfırdan kurulmak zorunda değil.

**Kabul kriteri:** Release pipeline hangi testlerin hangi platformda geçtiğini ve hangilerinin atlandığını açıkça göstermeli. Canlı doğrulama yapılmadan `live verified` etiketi verilmemeli. Mevcut 319/197 sayıları korunacak bir başlangıç referansı; sırf sayı korumak için anlamsız testler tutulmamalı.

## 17. CBX-13 — Kimlik doğrulama aşamalarının doğru ifade edilmesi

**Kanıt:** Önceki kullanıcı terminal çıktısı (`+54`, ardından `+90`; SMS talebi HTTP 200; oturum öncesi `/web_api/me` HTTP 403); `src/app/authGate.ts`; `electron/phoneAuthFix.cjs`; `src/app/clubboxApp.ts:311–325`.

Mevcut sistemde Türk numarasındaki trunk zero düzeltmesi ve giriş aşaması bildirimleri zaten var. Bu nedenle yeniden telefon doğrulama altyapısı yazmak gerekmez. Ancak SMS talebinin kabul edilmesi ile SMS'in gerçekten alınması farklı olaylardır. Oturum açılmadan alınan 403 de tek başına kesin hata değildir. Önceki logda başarılı OTP doğrulaması gösterilmediğinden teslimat veya hesap sorununun kök nedeni belirlenemiyor.

**Öneri:** `SignedOut`, `AwaitingPhone`, `AwaitingOtp`, `VerifyingSession`, `Authenticated`, `Expired`, `Offline` gibi anlamlı kullanıcı durumları. Resend için kontrollü bekleme, doğru ülke kodunun kullanıcıya açık gösterimi ve resmi giriş akışı. SMS alınmadığında kesin sebep iddia etme. Hassas numara, kod ve oturum bilgilerini teşhis raporuna ekleme.

**Kabul kriteri:** Simülasyonda HTTP 200 ancak SMS teslimatı bilinmiyor, oturum öncesi 403, kullanıcı iptali, geçersiz OTP, ağ kopması ve geçerli oturum farklı durumlara karşılık gelmeli. Platformun doğrulama ve güvenlik kontrolleri aynen korunmalı.

## 18. CBX-14 — Paketleme ve platform sınırları

**Kanıt:** `package.json:37–81`; `electron/main.cjs:231–244`.

Dağıtım çıktısı `../clubdeck-app/release` olarak tanımlanmış. Repo dışında belirli bir komşu dizine yazılması, başka geliştiricilerin ve CI ortamının çalışma alanını gereksiz yere etkileyebilir. Windows yapılandırmasında `signAndEditExecutable: false` bulunuyor; imzalama ve notarization durumunu gerçek paket üzerinde doğrulamak gerekir. Sistem sesini Windows loopback üzerinden alma kodu platforma özgüdür; macOS'ta aynı davranışın mevcut olduğu varsayılmamalıdır.

**Öneri:** Repo içi ya da CI tarafından tanımlanan release output dizini; ayrı platform capability tablosu; imzalama/notarization ve dağıtılan paket smoke testleri. İmzalama anahtarları repo veya destek arşivine girmemeli.

**Kabul kriteri:** Temiz macOS ve Windows çalışma dizinlerinde paket üretimi, bilinen output yolu, gerçek paket kimliği ve izinler doğrulanmalı. Platformda desteklenmeyen ses özelliği açıkça belirtilmeli.

## 19. CBX-16 — Kayıt, clip ve gelecekteki AI işleme izinleri

**Kanıt:** `src/app/roomCtl.ts:660–697, 986–987`; `src/audio/audioEngine.ts:1428–1464`.

Mevcut kayıt başlatma yolu kullanıcı ayarını, replay durumunu ve onayı kontrol eder. Clip arm işlemi de ayrı uygunluk fonksiyonuna bağlıdır. Bunlar korunması gereken kontrollerdir. Ancak V2'de AI altyazısı, çeviri ve yeni kayıt yolları eklendiğinde sadece UI butonunun görünürlüğüne güvenmek yeterli olmayacaktır.

**Öneri:** Merkezi izin politikası, gerçek işlem başlangıcında ve ilgili oda izni değiştiğinde değerlendirilmeli. Recorder, clip buffer ve AI tap ayrı izin kapsamlarına sahip olmalı. Oda izni, platform kuralları ve gerekli katılımcı bilgilendirmesi/onayı sağlanmadan veri işlenmemeli. İzin iptali veya oda çıkışında tampon temizlenmeli. Varsayılan olarak AI işleme kapalı ve yerel olmalı; otomatik dışa aktarım yapılmamalı.

**Kabul kriteri:** İzin yokken hiçbir AI worker ses almamalı; izin iptalinde işlem durmalı; oda değişiminden sonra önceki odanın tamponu yeni oturuma taşınmamalı. Bu bölüm mevcut uygulamada izinsiz kayıt yapıldığının kanıtı değildir.

---

# PART III — Uygulanabilir geliştirme planı

## 20. Patch sıralaması ve PR kapsamı

| Patch | Değişiklik | Başarı ölçütü |
|---|---|---|
| ARCH-001 | Runtime + dependency triage (CBX-09/10) | Desteklenen Node, kontrollü lockfile ve doğrulanmış paket |
| ARCH-002 | Bounded diagnostics + report sanitization (CBX-06/07/08) | Sınırlı bellek ve güvenli rapor, doğru unknown durumu |
| ARCH-003 | Üretim/test oda davranışının sabitlenmesi (CBX-01/12) | Gerçek renderer orkestrasyonunu kapsayan regression tests |
| ARCH-004 | Session kernel + lifecycle scopes (CBX-01/02/15) | Tek oda yaşam döngüsü, eski olayların iptali |
| ARCH-005 | Bağımsız monitor/record buses (CBX-03) | Dinleme ayarı kayıt seviyesini değiştirmiyor |
| ARCH-006 | Recording state machine ve disk writer (CBX-04/05) | Uzun kayıt, kontrollü stop ve hata kurtarma |
| ARCH-007 | Smart Listening + Voice Calibration | Kullanıcı tarafından hissedilen ses iyileştirmesi |
| ARCH-008 | Audio Doctor / Flight Recorder | Teknik olay zaman çizelgesi, kullanıcı dostu açıklamalar |
| ARCH-009 | İzinli yerel altyazı/çeviri (CBX-16) | AI hatası temel ses işlevini etkilemiyor |
| ARCH-010 | Strict migration + release acceptance (CBX-11/12/14) | Her platformda ayrı doğrulanmış paket ve kalite raporu |

Strict kontrolleri ARCH-004'ten itibaren yeni çekirdeğe uygulanır; son patch genel geçişin tamamlanması içindir. Güvenlik bulguları PR sırası nedeniyle ertelenmemeli; dağıtım öncesi risk değerlendirmesi ayrı kapıdır.

## 21. Önerilen dizin organizasyonu

Aşağıdaki yapı bir öneridir; mevcut dosyalar değildir. Mevcut `src/domain`, `src/audio`, `src/api` içindeki işe yarayan modüller korunarak kademeli geçiş yapılacaktır.

```text
src/
  bootstrap/           # Composition root
  application/         # Commands, orchestration, selectors
  domain/
    session/           # Tek reducer ve typed effects
    audio/             # Routing ve permission kuralları
  ports/               # Room, RTC, realtime, storage sözleşmeleri
  adapters/            # Mevcut Clubhouse/Agora/PubNub sınıflarına adaptör
  audio/
    graph/             # Track registry, bağımsız bus'lar
    dsp/               # Kalibrasyon, gain, EQ, limiter
    recording/         # Durum makinesi, writer port
  reliability/         # Bounded events, health classifier
  presentation/        # View ve kullanıcı etkileşimi
  intelligence/        # Opt-in worker istemcisi
 electron/
  services/            # İzinli dosya yazımı, OS entegrasyonu
  workers/             # Gerçek zamanlı ses yolundan ayrı AI
 tests/
  integration/         # Gerçek production orkestrasyonu
  performance/         # Sentetik ses ve uzun oturum benchmark'ı
```

Yeni klasör sayısı başarı ölçütü değildir. Daha az dosya bağımlılığı, daha açık kaynak sahipliği ve daha güvenilir kullanıcı davranışı başarı ölçütüdür.

## 22. Ölçülebilir kabul kriterleri (önerilen hedefler)

| Test | Önerilen başlangıç hedefi |
|---|---|
| Dinleme/kayıt izolasyonu | Dinleme mute işlemi kayıt seviyesini değiştirmez |
| Oda churn | 100 sentetik giriş/çıkışta eski abonelik ve timer kalmaz |
| Uzun kayıt | 4 saat, sınırlı chunk kuyruğu, oynatılabilir çıktı |
| Ses kalibrasyonu | Sessizlikte gürültü yükseltmez, clipping oluşturmaz |
| Ek DSP gecikmesi | Ölçülmüş hedef < 10 ms; cihaz bazında rapor |
| Diagnostics | Yapılandırılmış kapasite, kişisel veri yok |
| AI kapalıyken ek bellek | Hedef < 50 MB; baseline ile ölçüm |
| AI hata izolasyonu | Worker kapanınca canlı ses devam eder |
| Oturum/izin değişimi | Kayıt ve AI kaynakları ilgili kapsamda durur |
| Platform desteği | macOS arm64 ve Windows için ayrı PASS/FAIL/NOT RUN |

Bunlar ölçülmüş sonuçlar değildir. Gerçek cihaz ölçümleri olmadan hız, bellek veya ses kalitesi kazanımı yüzdesi verilmemelidir.

## 23. Ürün tarafında mimarinin kullanıcıya karşılığı

- **Smart Listening:** Mevcut kişiye özel volume kontrolü üzerine otomatik ses dengeleme. Dinleyici teknik ayar yapmak zorunda kalmasın; kayıt etkilenmesin.
- **Personal Voice:** Kullanıcı kısa bir mikrofon örneğiyle doğal/stüdyo/net konuşma profili oluşturabilsin. Agora'nın kendi ses işleme katmanıyla çifte AGC veya denoiser uygulanmasın.
- **Audio Doctor:** “Sesim gidiyor mu?” sorusuna mikrofon sinyali, RTC yayın durumu ve ağ ölçümleri üzerinden kanıta dayalı açıklama. Karşı tarafın sesi gerçekten duyduğu, yalnızca yerel istatistiklerden kesin olarak iddia edilmesin.
- **Reliable Studio:** Uzun izinli kayıtlar güvenilir şekilde tamamlanabilsin; dinleme ve yayın/kayıt yolları bağımsız yönetilsin.
- **Conversation Intelligence:** Gerekli izinlerle yerel altyazı ve çeviri; AI çökse de konuşma devam etsin.

İlk gösterilebilir ürün farkı: Aynı sentetik ses senaryosunda eski/yeni sürümü karşılaştırmak. Bir konuşmacının dinleme seviyesini sıfırla; izinli kayıt çıktısını karşılaştır. Ardından kontrollü mikrofon kalibrasyonu ve teşhis panelini göster. Böylece katkı yalnızca bir yeniden düzenleme değil, ölçülebilir bir kullanıcı deneyimi değişimi olur.

## 24. Korunması gereken mevcut mühendislik kararları

- Electron sandbox, context isolation ve nodeIntegration kapalı pencere yapılandırmaları.
- IPC ve API işlem sınırları, log redaksiyonu ve CSP kontrolleri.
- Var olan generation guard ve reconnect/backoff politikaları.
- Sandbox transport, fixture ve BDD test altyapısı.
- Monitor/broadcast ayrımı, müzik modu, harici ses routing ve mute davranışı.
- Kayıt/clip uygunluğu ve kullanıcı kontrolü.
- Türkçe/İngilizce i18n, tema token sistemi ve mevcut erişilebilirlik testleri.

## 25. Sonuç / Maintainer değerlendirmesi

Clubbox için yeniden mimarileştirme önerisinin gerekçesi daha fazla teknoloji kullanmak değil, **tek bir güvenilir oda yaşam döngüsü, bağımsız ses yolları ve kontrollü kaynak yönetimi** kurmaktır. Önce test ile üretim arasındaki yürütme farkı daraltılmalı; ardından ses grafiği ve kayıt sistemi yeniden düzenlenmelidir. Bu temel üzerinde ürün özellikleri güvenli şekilde geliştirilebilir.

İlk görüşmede maintainer ile kayıt miksajının beklenen semantiği, tek oda çekirdeğine geçiş ve ilk PR'ın kapsamı netleştirilmeli. Kamuya açık GitHub deposu, tek başına yeniden dağıtım izni anlamına gelmez. Bu arşiv incelemesinde kaynak kod değiştirilmemiş, GitHub'a commit gönderilmemiş ve canlı hesap üzerinde işlem yapılmamıştır.

### Referans notu

Dosya ve satır referansları yukarıda belirtilen commit'e ait arşiv üzerinden verilmiştir. Yeni commit'lerde satırlar değişebilir. Harici model çağrısı, tam güvenlik taraması veya yeniden çalıştırılmış benchmark yapılmadığından bu çalışma bir statik mimari/uygulama incelemesi olarak değerlendirilmelidir.


---

## Export status

```text
REPORT_ID        CLUBBOX-ARCH-000
FINDINGS         16
SOURCE_INTEGRITY VERIFIED
SOURCE_MUTATION  NONE
MODEL_INFERENCE  NOT RUN
RUNTIME_TESTS    NOT RUN
FINAL_STATE      REVIEW_COMPLETE / VALIDATION_PENDING
END_OF_REPORT
```
