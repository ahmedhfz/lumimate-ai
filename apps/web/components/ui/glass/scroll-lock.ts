// Sayfa kaydırma kilidi (paneller, komut paleti): yığına duyarlı, tek uygulama.
// Kilit body'ye verilir: html'in overflow'u "visible" kaldıkça body'nin overflow'u viewport'a yayılır, kaydırma
// kabı viewport olarak kalır (≥1024 yapışkan kenar çubuğu yerinde durur). html'e verilseydi body'nin
// overflow-x:hidden'ı (globals.css) yayılmaz, body kendi kaydırma kabına dönüşür ve yapışkan öğeler ekrandan çıkardı.
// Klasik kaydırma çubuklu masaüstünde çubuk kalkınca düzen kaymasın diye çubuk genişliği body'nin sağ dolgusuyla
// telafi edilir. Açılıştaki satır içi değerler saklanır, son kilit kalkınca geri yazılır.

const holders: string[] = [];
let saved: { overflow: string; paddingRight: string } | null = null;

export function lockPageScroll(id: string) {
  if (holders.includes(id)) return;
  if (holders.length === 0) {
    const { body, documentElement } = document;
    const scrollbarWidth = window.innerWidth - documentElement.clientWidth;
    saved = { overflow: body.style.overflow, paddingRight: body.style.paddingRight };
    if (scrollbarWidth > 0) {
      const currentPadding = Number.parseFloat(getComputedStyle(body).paddingRight) || 0;
      body.style.paddingRight = `${currentPadding + scrollbarWidth}px`;
    }
    body.style.overflow = "hidden";
  }
  holders.push(id);
}

export function unlockPageScroll(id: string) {
  const index = holders.indexOf(id);
  if (index < 0) return;
  holders.splice(index, 1);
  if (holders.length > 0 || !saved) return;
  const { body } = document;
  body.style.overflow = saved.overflow;
  body.style.paddingRight = saved.paddingRight;
  saved = null;
}
