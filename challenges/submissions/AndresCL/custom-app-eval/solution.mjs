/**
 * Simulated mobile device and deterministic agent for the DeskPulse coworking booking flow.
 */

const MODAL_ALLOWED_RES = new Set([
  'com.example.deskpulse:id/promo_dismiss',
  'com.example.deskpulse:id/promo_accept',
]);

/**
 * Simulates a Lusor-format mobile UI device with strict state transitions.
 */
export class SimulatedDevice {
  /**
   * @param {object} fixture - Parsed screens.json fixture.
   * @param {object} [options] - Optional configuration.
   * @param {string} [options.targetRoom] - Expected room name for list transition.
   * @param {string} [options.targetDuration] - Expected duration for picker transition.
   */
  constructor(fixture, options = {}) {
    if (!fixture || !Array.isArray(fixture.screens) || fixture.screens.length === 0) {
      throw new Error('Invalid fixture: screens array is required.');
    }
    this.screens = fixture.screens;
    this.currentIndex = 0;
    this.targetRoom = options.targetRoom ?? 'Focus Pod B';
    this.targetDuration = options.targetDuration ?? '2 hours';
    this.transitions = [this.screens[0].name];
  }

  /**
   * Returns a shallow-cloned snapshot of the current screen.
   */
  getSnapshot() {
    const screen = this.screens[this.currentIndex];
    return {
      seq: screen.seq,
      name: screen.name,
      modalOpen: Boolean(screen.modalOpen),
      elements: screen.elements.map((el) => ({ ...el, bounds: [...el.bounds] })),
    };
  }

  /**
   * Attempts to tap an element by its current screen ref.
   * @param {string} ref - Element reference (e.g. "e2").
   */
  tap(ref) {
    const screen = this.screens[this.currentIndex];
    const element = screen.elements.find((el) => el.ref === ref);

    if (!element) {
      throw new Error(`stale_ref: "${ref}" does not exist on screen "${screen.name}".`);
    }
    if (screen.modalOpen && !MODAL_ALLOWED_RES.has(element.res)) {
      throw new Error(`overlay_modal: tap on "${ref}" blocked by open modal.`);
    }
    if (!element.clickable) {
      throw new Error(`not_clickable: "${ref}" (${element.text}) is not clickable.`);
    }
    if (!element.enabled) {
      throw new Error(`disabled_control: "${ref}" (${element.text}) is disabled.`);
    }

    this.#advanceIfValid(screen.name, element);
    return this.getSnapshot();
  }

  #advanceIfValid(screenName, element) {
    const isExpectedTransition =
      (screenName === 'home_with_promo_modal' &&
        element.res === 'com.example.deskpulse:id/promo_dismiss') ||
      (screenName === 'workspace_list' &&
        element.text === 'Select' &&
        element.desc.includes(this.targetRoom)) ||
      (screenName === 'duration_picker' && element.text === this.targetDuration) ||
      (screenName === 'booking_review' &&
        element.res === 'com.example.deskpulse:id/confirm_booking');

    if (!isExpectedTransition) {
      throw new Error(
        `unexpected_action: "${element.text}" (${element.res}) does not advance "${screenName}".`
      );
    }

    if (this.currentIndex < this.screens.length - 1) {
      this.currentIndex += 1;
      this.transitions.push(this.screens[this.currentIndex].name);
    }
  }
}

/**
 * Extracts a numeric currency value from a UI label (e.g. "Total due: $44.00" -> 44).
 * @param {string} text
 * @returns {number}
 */
export function parseCurrencyAmount(text) {
  const match = String(text).match(/\$(\d+(?:\.\d{1,2})?)/);
  if (!match) {
    throw new Error(`price_parsing: unable to parse currency amount from "${text}".`);
  }
  return Number.parseFloat(match[1]);
}

function findClickableEnabled(elements, predicate, description) {
  const matches = elements.filter((el) => el.clickable && el.enabled && predicate(el));
  if (matches.length === 0) {
    throw new Error(`element_not_found: no enabled clickable element for ${description}.`);
  }
  if (matches.length > 1) {
    throw new Error(`ambiguous_selector: ${matches.length} elements matched ${description}.`);
  }
  return matches[0];
}

function findByRes(elements, res) {
  const el = elements.find((item) => item.res === res);
  if (!el) {
    throw new Error(`element_not_found: missing element with res "${res}".`);
  }
  return el;
}

/**
 * Executes the DeskPulse booking flow against a SimulatedDevice.
 * @param {SimulatedDevice} device
 * @param {object} intent
 * @param {string} intent.roomName
 * @param {string} intent.duration
 * @param {number} intent.maxTotal
 */
export function runDeskPulseBooking(device, { roomName, duration, maxTotal }) {
  const maxSteps = 10;

  for (let step = 0; step < maxSteps; step += 1) {
    const snapshot = device.getSnapshot();

    if (snapshot.name === 'booking_confirmed') {
      const confirmedRoom = findByRes(snapshot.elements, 'com.example.deskpulse:id/confirmed_room').text;
      const confirmedDuration = findByRes(
        snapshot.elements,
        'com.example.deskpulse:id/confirmed_duration'
      ).text;
      const totalText = findByRes(snapshot.elements, 'com.example.deskpulse:id/confirmed_total').text;
      const codeText = findByRes(snapshot.elements, 'com.example.deskpulse:id/confirmation_code').text;

      return {
        roomName: confirmedRoom,
        duration: confirmedDuration,
        total: parseCurrencyAmount(totalText),
        confirmationCode: codeText.replace(/^Code:\s*/i, '').trim(),
        transitions: [...device.transitions],
      };
    }

    if (snapshot.modalOpen) {
      const dismissBtn = findClickableEnabled(
        snapshot.elements,
        (el) => el.res === 'com.example.deskpulse:id/promo_dismiss',
        'promo modal dismiss'
      );
      device.tap(dismissBtn.ref);
      continue;
    }

    if (snapshot.name === 'workspace_list') {
      const selectBtn = findClickableEnabled(
        snapshot.elements,
        (el) => el.text === 'Select' && el.desc === `Select ${roomName}`,
        `Select button for ${roomName}`
      );
      device.tap(selectBtn.ref);
      continue;
    }

    if (snapshot.name === 'duration_picker') {
      const durationBtn = findClickableEnabled(
        snapshot.elements,
        (el) => el.text === duration,
        `duration "${duration}"`
      );
      device.tap(durationBtn.ref);
      continue;
    }

    if (snapshot.name === 'booking_review') {
      const totalEl = findByRes(snapshot.elements, 'com.example.deskpulse:id/total_due');
      const totalDue = parseCurrencyAmount(totalEl.text);
      if (totalDue > maxTotal) {
        throw new Error(`budget_exceeded: total $${totalDue.toFixed(2)} exceeds max $${maxTotal.toFixed(2)}.`);
      }
      const confirmBtn = findClickableEnabled(
        snapshot.elements,
        (el) => el.res === 'com.example.deskpulse:id/confirm_booking',
        'Confirm booking button'
      );
      device.tap(confirmBtn.ref);
      continue;
    }

    throw new Error(`unhandled_screen: "${snapshot.name}".`);
  }

  throw new Error('max_steps_exceeded: agent did not reach confirmation screen.');
}
