const ID = "com.example.slabmarket:id/";
const MAX_TOTAL_USD = 150;

// Takes a fresh snapshot, finds one element, and taps it.
function findAndTap(device, matches) {
  const screen = device.snapshot();
  const el = screen.elements.find(matches);
  if (!el) throw new Error(`No matching element on screen "${screen.name}"`);
  const result = device.tap({ ref: el.ref, seq: screen.seq });
  if (!result.ok) throw new Error(`Tap on "${el.text}" failed: ${result.reason}`);
}

export function buyCard(device) {
  // Screen 1: close the promo sheet
  findAndTap(device, (el) => el.text === "Maybe later");

  // Screen 2: tap the "Graded" filter
  findAndTap(device, (el) => el.text === "Graded");

  // Screen 3: tap "Ember Drake #12"
  findAndTap(device, (el) => el.text === "Ember Drake #12");

  // Screen 4: tap the "Buy" button that is Grade 9 and enabled
  findAndTap(device, (el) => el.text === "Buy" && el.desc.includes("Grade 9") && el.enabled);

  // Screen 5: read the total, stop if it is over budget, then place the order
  const checkout = device.snapshot();
  const totalEl = checkout.elements.find((el) => el.res === ID + "order_total");
  const totalUsd = Number(totalEl.text.match(/\$(\d+\.\d{2})/)[1]);

  if (totalUsd >= MAX_TOTAL_USD) {
    return { purchased: false, totalUsd, orderCode: null };
  }

  findAndTap(device, (el) => el.text === "Place order");
  

  // Screen 6: read the order code
  const confirmed = device.snapshot();
  const codeEl = confirmed.elements.find((el) => el.res === ID + "confirm_code");
  const orderCode = codeEl.text.match(/#([A-Z0-9-]+)/)[1];

  return { purchased: true, totalUsd, orderCode };

  
}
