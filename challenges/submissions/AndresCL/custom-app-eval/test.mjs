import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SimulatedDevice, runDeskPulseBooking } from './solution.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE_PATH = path.join(__dirname, 'screens.json');

function loadBaseFixture() {
  return JSON.parse(fs.readFileSync(FIXTURE_PATH, 'utf8'));
}

function renumberRefs(elements) {
  return elements.map((el, index) => ({
    ...el,
    ref: `e${index}`,
  }));
}

function createShiftedFixture(baseFixture) {
  const cloned = structuredClone(baseFixture);

  const listScreen = cloned.screens.find((s) => s.name === 'workspace_list');
  listScreen.elements.splice(1, 0, {
    ref: 'e0',
    text: 'Peak hours: 20% off with code DESK20',
    desc: 'Promotional announcement banner',
    res: 'com.example.deskpulse:id/peak_banner',
    bounds: [48, 230, 1032, 280],
    clickable: false,
    enabled: true,
  });

  const podBTitle = listScreen.elements.find((el) => el.res === 'com.example.deskpulse:id/room_title_b');
  podBTitle.text = 'Quiet Booth D';
  podBTitle.desc = 'Workspace: Quiet Booth D';

  const podBSelect = listScreen.elements.find(
    (el) => el.res === 'com.example.deskpulse:id/select_focus_pod_b'
  );
  podBSelect.desc = 'Select Quiet Booth D';
  listScreen.elements = renumberRefs(listScreen.elements);

  const reviewScreen = cloned.screens.find((s) => s.name === 'booking_review');
  const totalDueEl = reviewScreen.elements.find(
    (el) => el.res === 'com.example.deskpulse:id/total_due'
  );
  totalDueEl.text = 'Total due: $48.50';

  const confirmedScreen = cloned.screens.find((s) => s.name === 'booking_confirmed');
  confirmedScreen.elements.find((el) => el.res === 'com.example.deskpulse:id/confirmed_room').text =
    'Quiet Booth D';
  confirmedScreen.elements.find((el) => el.res === 'com.example.deskpulse:id/confirmed_total').text =
    'Total paid: $48.50';
  confirmedScreen.elements.find(
    (el) => el.res === 'com.example.deskpulse:id/confirmation_code'
  ).text = 'Code: DP-9917';

  return cloned;
}

function testBaseFixture() {
  const fixture = loadBaseFixture();
  const device = new SimulatedDevice(fixture, {
    targetRoom: 'Focus Pod B',
    targetDuration: '2 hours',
  });

  const result = runDeskPulseBooking(device, {
    roomName: 'Focus Pod B',
    duration: '2 hours',
    maxTotal: 45,
  });

  assert.deepEqual(result, {
    roomName: 'Focus Pod B',
    duration: '2 hours',
    total: 44,
    confirmationCode: 'DP-8492',
    transitions: [
      'home_with_promo_modal',
      'workspace_list',
      'duration_picker',
      'booking_review',
      'booking_confirmed',
    ],
  });
}

function testShiftedFixture() {
  const shifted = createShiftedFixture(loadBaseFixture());
  const device = new SimulatedDevice(shifted, {
    targetRoom: 'Quiet Booth D',
    targetDuration: '2 hours',
  });

  const result = runDeskPulseBooking(device, {
    roomName: 'Quiet Booth D',
    duration: '2 hours',
    maxTotal: 50,
  });

  assert.deepEqual(result, {
    roomName: 'Quiet Booth D',
    duration: '2 hours',
    total: 48.5,
    confirmationCode: 'DP-9917',
    transitions: [
      'home_with_promo_modal',
      'workspace_list',
      'duration_picker',
      'booking_review',
      'booking_confirmed',
    ],
  });
}

function testNegativeGuards() {
  const fixture = loadBaseFixture();

  // 1. Modal blocks underlying element tap
  const modalDevice = new SimulatedDevice(fixture);
  assert.throws(() => modalDevice.tap('e3'), /overlay_modal/);

  // 2. Disabled control cannot be tapped
  const listDevice = new SimulatedDevice(fixture);
  listDevice.tap('e2'); // dismiss modal
  assert.throws(() => listDevice.tap('e2'), /disabled_control/);

  // 3. Budget cap prevents confirmation
  const budgetDevice = new SimulatedDevice(fixture);
  assert.throws(
    () =>
      runDeskPulseBooking(budgetDevice, {
        roomName: 'Focus Pod B',
        duration: '2 hours',
        maxTotal: 30,
      }),
    /budget_exceeded/
  );
}

testBaseFixture();
testShiftedFixture();
testNegativeGuards();

console.log('All DeskPulse tests passed (base, shifted-ref, and negative guards).');
