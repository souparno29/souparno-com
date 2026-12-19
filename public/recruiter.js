/* Recruiter chat — vanilla JS, no dependencies. */
(function () {
  'use strict';

  var form = document.getElementById('chat-form');
  var messagesEl = document.getElementById('chat-messages');
  var input = document.getElementById('chat-input');
  var sendBtn = document.getElementById('chat-send');
  var resetBtn = document.getElementById('chat-reset');
  var fileInput = document.getElementById('chat-file');
  var fileChip = document.getElementById('chat-file-chip');
  var fileName = document.getElementById('chat-file-name');
  var fileRemove = document.getElementById('chat-file-remove');

  if (!form || !messagesEl || !input || !sendBtn) return;

  var selectedFile = null;
  var busy = false;
  var completed = false;

  function scrollToBottom() {
    messagesEl.scrollTop = messagesEl.scrollHeight;
  }

  function addBubble(role, text) {
    var bubble = document.createElement('div');
    bubble.className = 'chat-bubble ' + role;
    if (role === 'user-file') {
      bubble.className = 'chat-bubble user';
      var icon = document.createElement('span');
      icon.className = 'chat-file-badge';
      icon.textContent = 'PDF / DOCX';
      bubble.appendChild(icon);
      bubble.appendChild(document.createTextNode(' ' + text));
    } else {
      bubble.textContent = text;
    }
    messagesEl.appendChild(bubble);
    scrollToBottom();
    return bubble;
  }

  function addTyping() {
    var typing = document.createElement('div');
    typing.className = 'chat-bubble assistant chat-typing';
    typing.innerHTML = '<span></span><span></span><span></span>';
    messagesEl.appendChild(typing);
    scrollToBottom();
    return typing;
  }

  function formatCad(value) {
    try {
      return new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD', maximumFractionDigits: 0 }).format(Number(value) || 0);
    } catch (e) {
      return '$' + Math.round(Number(value) || 0).toLocaleString();
    }
  }

  function formatHourly(value) {
    try {
      return new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(value) || 0) + '/hr';
    } catch (e) {
      return '$' + Number(value || 0).toFixed(2) + '/hr';
    }
  }

  function userTimezone() {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Vancouver';
    } catch (e) {
      return 'America/Vancouver';
    }
  }

  function formatSlot(iso) {
    var date = new Date(iso);
    if (isNaN(date.getTime())) return String(iso);
    try {
      return new Intl.DateTimeFormat(undefined, {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      }).format(date);
    } catch (e) {
      return date.toLocaleString();
    }
  }

  function selectSlot(iso) {
    if (busy) return;
    addBubble('user', 'Book: ' + formatSlot(iso));
    var payload = new FormData();
    payload.append('booking_action', 'select_slot');
    payload.append('slot', iso);
    payload.append('timezone', userTimezone());
    sendPayload(payload);
  }

  function createSlotButtons(container, slots) {
    var list = document.createElement('div');
    list.className = 'chat-slot-list';
    slots.forEach(function (iso) {
      var button = document.createElement('button');
      button.type = 'button';
      button.className = 'chat-slot';
      button.textContent = formatSlot(iso);
      button.addEventListener('click', function () { selectSlot(iso); });
      list.appendChild(button);
    });
    container.appendChild(list);
  }

  function renderBookingOptions(options) {
    if (!options) return;
    var card = document.createElement('div');
    card.className = 'chat-result chat-booking-card';
    var label = document.createElement('p');
    label.className = 'mono-label';
    label.textContent = '30-min intro call';
    card.appendChild(label);
    var title = document.createElement('h3');
    title.className = 'chat-result-title';
    title.textContent = 'Pick a time that works.';
    card.appendChild(title);
    var copy = document.createElement('p');
    copy.className = 'chat-result-summary';
    copy.textContent = 'Times are shown in your local timezone. Pick one and I’ll book it on Calendly — the invite and reschedule/cancel links arrive by email.';
    card.appendChild(copy);

    if (Array.isArray(options.slots) && options.slots.length) {
      createSlotButtons(card, options.slots);
    }
    if (options.fallbackUrl) {
      var link = document.createElement('a');
      link.className = 'btn btn-ghost';
      link.href = options.fallbackUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = options.slots && options.slots.length ? 'More times on Calendly ↗' : 'Pick a time on Calendly ↗';
      card.appendChild(link);
    }
    messagesEl.appendChild(card);
    scrollToBottom();
  }

  function renderBookingConfirmation(confirmation) {
    if (!confirmation) return;
    var card = document.createElement('div');
    card.className = 'chat-result decision-yes chat-confirmation';
    var label = document.createElement('p');
    label.className = 'mono-label';
    label.textContent = 'Fit check result · booked';
    card.appendChild(label);
    var title = document.createElement('h3');
    title.className = 'chat-result-title';
    title.textContent = 'You’re booked for a 30-min intro call.';
    card.appendChild(title);
    var when = document.createElement('p');
    when.className = 'chat-result-summary';
    when.textContent = formatSlot(confirmation.startTime) + ' · ' + userTimezone();
    card.appendChild(when);
    var note = document.createElement('p');
    note.className = 'chat-result-contact';
    note.textContent = 'Calendly has sent the calendar invite and links to reschedule or cancel. Check your inbox (and spam folder).';
    card.appendChild(note);
    var actions = document.createElement('div');
    actions.className = 'chat-result-actions';
    if (confirmation.rescheduleUrl) {
      var reschedule = document.createElement('a');
      reschedule.className = 'btn btn-ghost';
      reschedule.href = confirmation.rescheduleUrl;
      reschedule.target = '_blank';
      reschedule.rel = 'noopener noreferrer';
      reschedule.textContent = 'Reschedule ↗';
      actions.appendChild(reschedule);
    }
    if (confirmation.cancelUrl) {
      var cancel = document.createElement('a');
      cancel.className = 'btn btn-ghost';
      cancel.href = confirmation.cancelUrl;
      cancel.target = '_blank';
      cancel.rel = 'noopener noreferrer';
      cancel.textContent = 'Cancel ↗';
      actions.appendChild(cancel);
    }
    if (actions.childNodes.length) card.appendChild(actions);
    messagesEl.appendChild(card);
    scrollToBottom();
  }

  function renderResult(result) {
    var card = document.createElement('div');
    card.className = 'chat-result decision-' + result.decision;

    var eyebrow = document.createElement('p');
    eyebrow.className = 'mono-label';
    eyebrow.textContent = result.decision === 'no' ? 'Fit check result · not a match' : 'Fit check result';
    card.appendChild(eyebrow);

    var title = document.createElement('h3');
    title.className = 'chat-result-title';
    title.textContent = result.headline;
    card.appendChild(title);

    var summary = document.createElement('p');
    summary.className = 'chat-result-summary';
    summary.textContent = result.summary;
    card.appendChild(summary);

    if (result.decision !== 'no' && Array.isArray(result.reasons) && result.reasons.length) {
      var list = document.createElement('ul');
      list.className = 'chat-result-reasons';
      result.reasons.forEach(function (reason) {
        var li = document.createElement('li');
        li.textContent = reason;
        list.appendChild(li);
      });
      card.appendChild(list);
    }

    var actions = document.createElement('div');
    actions.className = 'chat-result-actions';

    if (result.interested && result.resume && result.resume.downloadUrl) {
      var resumeLink = document.createElement('a');
      resumeLink.className = 'btn btn-accent';
      resumeLink.href = result.resume.downloadUrl;
      resumeLink.setAttribute('download', '');
      resumeLink.textContent = 'Download matched résumé';
      actions.appendChild(resumeLink);

      var resumeNote = document.createElement('p');
      resumeNote.className = 'chat-result-meta';
      resumeNote.textContent = 'Matched: ' + result.resume.title;
      card.appendChild(resumeNote);
    }

    if (result.interested && Array.isArray(result.bookingSlots) && result.bookingSlots.length) {
      var bookingBox = document.createElement('div');
      bookingBox.className = 'chat-booking';
      var bookingLabel = document.createElement('p');
      bookingLabel.className = 'mono-label';
      bookingLabel.textContent = '30-min intro call · pick a time (your local time)';
      bookingBox.appendChild(bookingLabel);
      createSlotButtons(bookingBox, result.bookingSlots);
      card.appendChild(bookingBox);
    }

    if (result.interested) {
      if (result.bookingUrl) {
        var book = document.createElement('a');
        book.className = 'btn btn-ghost';
        book.href = result.bookingUrl;
        book.target = '_blank';
        book.rel = 'noopener noreferrer';
        book.textContent = result.bookingSlots && result.bookingSlots.length ? 'More times on Calendly ↗' : 'Book a 30-min intro call ↗';
        actions.appendChild(book);
      } else if (!(result.bookingSlots && result.bookingSlots.length)) {
        var emailBook = document.createElement('a');
        emailBook.className = 'btn btn-ghost';
        emailBook.href = '/#contact';
        emailBook.textContent = 'Use the contact form';
        actions.appendChild(emailBook);
      }
    }

    if (actions.childNodes.length) card.appendChild(actions);

    var contact = document.createElement('p');
    contact.className = 'chat-result-contact';
    if (result.decision === 'no') {
      contact.textContent = 'If the role changes or the rate moves, send the updated details via the ';
    } else {
      contact.textContent = 'Questions or want to share more detail? Use the ';
    }
    var mail = document.createElement('a');
    mail.href = result.contactUrl || '/#contact';
    mail.textContent = 'contact form';
    contact.appendChild(mail);
    contact.appendChild(document.createTextNode('.'));
    card.appendChild(contact);

    var again = document.createElement('button');
    again.type = 'button';
    again.className = 'text-link admin-link-btn chat-again';
    again.textContent = 'Start another fit check';
    again.addEventListener('click', startOver);
    card.appendChild(again);

    messagesEl.appendChild(card);
    scrollToBottom();
  }

  function setBusy(value) {
    busy = value;
    sendBtn.disabled = value;
    input.disabled = value;
    if (fileInput) fileInput.disabled = value;
    sendBtn.textContent = value ? 'Thinking…' : 'Send';
  }

  function clearSelectedFile() {
    selectedFile = null;
    if (fileInput) fileInput.value = '';
    if (fileChip) fileChip.hidden = true;
    if (fileName) fileName.textContent = '';
  }

  async function sendPayload(payload) {
    setBusy(true);
    var typing = addTyping();
    try {
      var response = await fetch('/api/recruiter/chat', { method: 'POST', body: payload });
      var data = {};
      try {
        data = await response.json();
      } catch (e) {}
      typing.remove();
      if (!response.ok || !data.ok) {
        addBubble('assistant', data.error || 'Something went wrong. Try again in a moment, or use the contact form at /#contact.');
        return;
      }
      if (data.reply) addBubble('assistant', data.reply);
      if (data.result) {
        completed = true;
        renderResult(data.result);
      }
      if (data.bookingOptions) renderBookingOptions(data.bookingOptions);
      if (data.bookingConfirmation) renderBookingConfirmation(data.bookingConfirmation);
      if (data.state && typeof data.state.completed === 'boolean') completed = data.state.completed;
    } catch (error) {
      typing.remove();
      addBubble('assistant', 'Network error — check your connection and try again, or use the contact form at /#contact.');
    } finally {
      setBusy(false);
      scrollToBottom();
    }
  }

  async function startOver() {
    if (busy) return;
    clearSelectedFile();
    input.value = '';
    completed = false;
    var payload = new FormData();
    payload.append('reset', '1');
    setBusy(true);
    try {
      var response = await fetch('/api/recruiter/chat', { method: 'POST', body: payload });
      var data = {};
      try {
        data = await response.json();
      } catch (e) {}
      messagesEl.textContent = '';
      addBubble('assistant', data.reply || 'Hi — upload or paste a job description, or tell me about the role.');
    } catch (e) {
      messagesEl.textContent = '';
      addBubble('assistant', 'Hi — upload or paste a job description, or tell me about the role.');
    } finally {
      setBusy(false);
      input.focus();
    }
  }

  if (fileInput) {
    fileInput.addEventListener('change', function () {
      selectedFile = fileInput.files && fileInput.files[0] ? fileInput.files[0] : null;
      if (!selectedFile) {
        clearSelectedFile();
        return;
      }
      if (!/\.(pdf|docx)$/i.test(selectedFile.name)) {
        addBubble('assistant', 'Please upload the job description as a PDF or DOCX, or paste the text.');
        clearSelectedFile();
        return;
      }
      if (selectedFile.size > 4 * 1024 * 1024) {
        addBubble('assistant', 'That file is too large — upload a JD under 4 MB or paste the text.');
        clearSelectedFile();
        return;
      }
      fileName.textContent = selectedFile.name;
      fileChip.hidden = false;
      input.focus();
    });
  }

  if (fileRemove) {
    fileRemove.addEventListener('click', clearSelectedFile);
  }

  input.addEventListener('input', function () {
    input.style.height = 'auto';
    input.style.height = Math.min(input.scrollHeight, 180) + 'px';
  });

  input.addEventListener('keydown', function (event) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      form.requestSubmit ? form.requestSubmit() : form.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
    }
  });

  form.addEventListener('submit', async function (event) {
    event.preventDefault();
    if (busy) return;
    var message = input.value.trim();
    if (!selectedFile && !message) return;

    var display;
    if (selectedFile) {
      display = selectedFile.name;
      addBubble('user-file', display);
    } else {
      addBubble('user', message);
    }

    var payload = new FormData();
    if (selectedFile) payload.append('file', selectedFile);
    if (message) payload.append('message', message);
    payload.append('timezone', userTimezone());

    var hadFile = Boolean(selectedFile);
    input.value = '';
    input.style.height = 'auto';
    clearSelectedFile();

    await sendPayload(payload);
    if (hadFile && completed) {
      // Completed flow resets via Start over; nothing else to do.
    }
  });

  if (resetBtn) {
    resetBtn.addEventListener('click', startOver);
  }
})();
