const card = document.getElementById('card');
const title = document.getElementById('title');
const sub = document.getElementById('sub');

window.overlay.onState((payload) => {
  const state = (payload && payload.state) || 'recording';
  card.dataset.state = state;
  if (state === 'recording') {
    title.textContent = 'عَبِّر · بيسجّل';
    sub.textContent = 'سيب الزرار لما تخلص';
  } else if (state === 'thinking') {
    title.textContent = 'عَبِّر · بيحوّل';
    sub.textContent = 'ثانية واحدة…';
  } else if (state === 'done') {
    title.textContent = 'عَبِّر · اتكتب';
    sub.textContent = 'النص نزل في البرنامج اللي قدامك';
  }
});
