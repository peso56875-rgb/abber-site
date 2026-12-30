/* One source for the four platform cards. Both downloads.html and the home
   page render this block, so the two places cannot drift apart. */
const cards = `
        <article class="dl-card">
          <div class="dl-art" aria-hidden="true">
            <img class="dl-char" src="art/dl-android.webp" alt="" width="520" height="536" loading="lazy" decoding="async">
          </div>
          <div class="dl-card-head"><span class="dl-icon"><svg class="icon" aria-hidden="true"><use href="#i-android"/></svg></span><h2>أندرويد</h2></div>
          <dl class="dl-meta">
            <div><dt>الإصدار</dt><dd>1.5</dd></div>
            <div><dt>الحجم</dt><dd>518 كيلوبايت</dd></div>
            <div><dt>الحالة</dt><dd>متاح للتنزيل</dd></div>
          </dl>
          <p class="dl-note">كيبورد كامل بالعربي، بالإيموجي والاقتراحات، وبتحويل الكلام العربي لإنجليزي في نفس المكان.</p>
          <a class="button button-primary dl-cta" href="https://github.com/peso56875-rgb/abber-site/releases/download/v1.5/abber-1.5.apk"><svg class="icon" aria-hidden="true"><use href="#i-download"/></svg>نزّل APK</a>
          <p class="dl-alt" aria-hidden="true"></p>
        </article>
        <article class="dl-card">
          <div class="dl-art" aria-hidden="true">
            <img class="dl-char" src="art/dl-windows.webp" alt="" width="560" height="392" loading="lazy" decoding="async">
          </div>
          <div class="dl-card-head"><span class="dl-icon"><svg class="icon" aria-hidden="true"><use href="#i-monitor"/></svg></span><h2>ويندوز</h2></div>
          <dl class="dl-meta">
            <div><dt>الإصدار</dt><dd>1.3</dd></div>
            <div><dt>الحجم</dt><dd>276 ميجا</dd></div>
            <div><dt>الحالة</dt><dd>متاح للتنزيل</dd></div>
          </dl>
          <p class="dl-note">النسخة المكتبية بتشتغل على الجهاز، وبتحوّل كلامك من غير ما تفتح المتصفح.</p>
          <a class="button button-primary dl-cta" href="https://github.com/peso56875-rgb/abber-site/releases/download/desktop-v1.3/Abber-Windows-1.3-Full.zip"><svg class="icon" aria-hidden="true"><use href="#i-download"/></svg>نزّل للويندوز</a>
          <p class="dl-alt"><a href="https://github.com/peso56875-rgb/abber-site/releases/download/desktop-v1.3/Abber-Windows-1.3-Lite.zip">فيه نسخة خفيفة · 100 ميجا</a></p>
        </article>
        <article class="dl-card">
          <div class="dl-art" aria-hidden="true">
            <img class="dl-char" src="art/dl-linux.webp" alt="" width="560" height="353" loading="lazy" decoding="async">
          </div>
          <div class="dl-card-head"><span class="dl-icon"><svg class="icon" aria-hidden="true"><use href="#i-terminal"/></svg></span><h2>لينكس</h2></div>
          <dl class="dl-meta">
            <div><dt>الإصدار</dt><dd>1.3</dd></div>
            <div><dt>الحجم</dt><dd>289 ميجا</dd></div>
            <div><dt>الحالة</dt><dd>متاح للتنزيل</dd></div>
          </dl>
          <p class="dl-note">ملف AppImage واحد بيشتغل على معظم التوزيعات من غير تثبيت.</p>
          <a class="button button-primary dl-cta" href="https://github.com/peso56875-rgb/abber-site/releases/download/desktop-v1.3/Abber-1.3-x86_64.AppImage"><svg class="icon" aria-hidden="true"><use href="#i-download"/></svg>نزّل AppImage</a>
          <p class="dl-alt"><a href="https://github.com/peso56875-rgb/abber-site/releases/download/desktop-v1.3/Abber-1.3-x86_64-Lite.AppImage">فيه نسخة خفيفة · 113 ميجا</a></p>
        </article>
        <article class="dl-card">
          <div class="dl-art" aria-hidden="true">
            <img class="dl-char" src="art/dl-mac.webp" alt="" width="560" height="361" loading="lazy" decoding="async">
          </div>
          <div class="dl-card-head"><span class="dl-icon"><svg class="icon" aria-hidden="true"><use href="#m-mac"/></svg></span><h2>ماك</h2></div>
          <dl class="dl-meta">
            <div><dt>الإصدار</dt><dd>1.3</dd></div>
            <div><dt>الحجم</dt><dd>270 ميجا</dd></div>
            <div><dt>الحالة</dt><dd>متاح للتنزيل</dd></div>
          </dl>
          <p class="dl-note">التطبيق بيفتح، والزرار الكبير والنسخ بيشتغلوا. تسجيل الصوت من الميكروفون مبني في النسخة لكن لسه ما اتجربش على ماك، فمافيش اختصار كيبورد ولا لصق تلقائي دلوقتي.</p>
          <a class="button button-primary dl-cta" href="https://github.com/peso56875-rgb/abber-site/releases/download/desktop-v1.3-mac/Abber-macOS-AppleSilicon.zip"><svg class="icon" aria-hidden="true"><use href="#i-download"/></svg>نزّل لماك · Apple Silicon</a>
          <p class="dl-alt"><a href="https://github.com/peso56875-rgb/abber-site/releases/download/desktop-v1.3-mac/Abber-macOS-Intel.zip">أجهزة ماك القديمة (Intel) · 276 ميجا</a></p>
        </article>
`;

document.querySelectorAll('[data-download-cards]').forEach((host) => {
  host.innerHTML = cards;
});
