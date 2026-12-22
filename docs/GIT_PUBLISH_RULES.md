# Commit, Push ve PR Kuralları

## Yetki

- Kullanıcı açıkça istemedikçe commit atılmaz, push yapılmaz, PR açılmaz.
- `main` hedefli PR için kullanıcının "main'e PR aç" ya da eşdeğer bir talimat vermesi gerekir.
- İşlem mevcut branch üzerinden yapılır; branch değiştirmek ya da yeni branch açmak gerekiyorsa önce kullanıcıya açıkça söylenir.
- Mission prompt commit/push/PR iznini açıkça veriyorsa publish yapılabilir.

## Commit

- Önce `docs/CURRENT_STATUS.md`, `docs/DECISIONS.md`, `docs/ROADMAP.md` ve ilgili domain dosyasının güncelliği kontrol edilir. Davranış, mimari, phase, risk veya karar değiştiyse ilgili docs commit'ten önce güncellenir. Kodla docs çelişiyorsa docs güncellenir ya da çelişki commit/publish raporunda açıkça yazılır.
- Çok sayıda dosya ya da farklı iş türü tek commit'e konmaz: runtime/code, dokümantasyon, dependency/config ve test/QA altyapısı ayrı commit'lere bölünür, her commit tek ana amaç taşır.
- Karışık worktree'de `git add -A` kullanılmaz; yalnız ilgili dosyalar explicit stage edilir.
- Mesaj Türkçe, kısa ve doğaldır; ör. `AI docs bilgi mimarisini sadeleştir`.

## Push ve PR

- Push sonrası kullanıcıya kısa Türkçe özet verilir: branch, commit hash'leri ve açıklamaları, upstream durumu, `origin/main` ya da ilgili base branch'e göre önde/geride bilgisi, çalıştırılan doğrulamanın sonucu.
- PR başlığı ve açıklaması Türkçe yazılır; açıklama değişen davranışı, riskleri ve çalıştırılan doğrulamayı kısa anlatır.
