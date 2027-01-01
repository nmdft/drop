(() => {
  const input = document.getElementById('code');
  const entry = input?.closest('.code-entry');
  const slots = entry ? [...entry.querySelectorAll('.code-slots span')] : [];
  if (!input || !entry || slots.length !== 4) return;
  entry.classList.add('enhanced');
  let lastAutoCode = '';
  const sync = () => {
    const digits = input.value.replace(/\D/g, '').slice(0, 4);
    if (input.value !== digits) input.value = digits;
    const focused = document.activeElement === input;
    const active = Math.min(digits.length, 3);
    slots.forEach((slot, index) => {
      slot.textContent = digits[index] || '';
      slot.classList.toggle('filled', index < digits.length);
      slot.classList.toggle('active', focused && index === active);
    });
    if (digits.length < 4) lastAutoCode = '';
    if (digits.length === 4 && digits !== lastAutoCode) {
      lastAutoCode = digits;
      input.form?.requestSubmit();
    }
  };
  input.addEventListener('input', sync);
  input.addEventListener('focus', () => {
    sync();
    input.setSelectionRange(input.value.length, input.value.length);
  });
  input.addEventListener('blur', sync);
  input.addEventListener('drop', event => event.preventDefault());
  sync();
})();
