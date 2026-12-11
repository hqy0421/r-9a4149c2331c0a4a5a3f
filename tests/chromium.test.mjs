import assert from "node:assert/strict";
import { test } from "node:test";
import { openLab, waitFor } from "./chrome.mjs";

test("Chromium renders the workbench, measures real boxes, and spends actual frames", async context => {
  const lab = await openLab();
  let currentPage;
  context.after(async () => {
    await currentPage?.close();
    await lab.close();
  });
  const page = await lab.page();
  currentPage = page;
  assert.match(lab.version.product, /Chrome|Edg/);

  await context.test("width control and ResizeObserver update real element dimensions", async () => {
    await waitFor(() => page.evaluate(() =>
      document.querySelector('[data-read-region="frame"]').lastElementChild.textContent.includes("px")));
    const result = await page.evaluate(async () => {
      const frame = document.querySelector(".survey-frame");
      const before = frame.getBoundingClientRect().width;
      const width = document.querySelector('[data-field="width"]');
      width.value = 785;
      width.dispatchEvent(new Event("input", { bubbles: true }));
      for (let frameId = 0; frameId < 4; frameId += 1) await new Promise(requestAnimationFrame);
      return {
        before,
        after: frame.getBoundingClientRect().width,
        displayed: document.querySelector('[data-read-region="frame"]').lastElementChild.textContent
      };
    });
    assert.equal(result.before, 755);
    assert.equal(result.after, 785);
    assert.match(result.displayed, /783/);
  });

  await context.test("the width protocol runs in real frames and restores the requested start", async () => {
    await page.evaluate(() => document.querySelector('[data-action="run"]').click());
    await waitFor(() => page.evaluate(() => document.querySelector(".trial-progress").textContent.includes("已完成")));
    const result = await page.evaluate(() => ({
      steps: [...document.querySelectorAll(".steps-table tbody tr")].map(row =>
        [...row.cells].map(cell => cell.textContent)),
      restored: document.querySelector(".survey-frame").getBoundingClientRect().width
    }));
    assert.equal(result.steps.length, 7);
    assert.equal(result.steps[0][2], "785 px");
    assert.ok(result.steps.every(step => parseFloat(step[4]) > 0));
    assert.equal(result.restored, 785);
  });

  await context.test("docking the band tightens the list and keeps a leader entry in the main plate", async () => {
    const docked = await page.evaluate(async () => {
      const dock = document.querySelector('[data-action="dock"]');
      dock.click();
      for (let frameId = 0; frameId < 4; frameId += 1) await new Promise(requestAnimationFrame);
      const frame = document.querySelector(".survey-frame");
      const band = frame.querySelector(".annotation-band");
      const rail = frame.querySelector(".leader-rail");
      return {
        frameDock: frame.dataset.dock,
        cue: getComputedStyle(band.querySelector(".cue-tight")).display,
        bandInsideSide: Boolean(frame.querySelector(".side-slot .annotation-band")),
        railVisible: rail.checkVisibility(),
        railInsidePrimary: Boolean(frame.querySelector(".primary-plate .leader-rail")),
        leaderStations: [...rail.querySelectorAll("button")].map(button => button.dataset.station),
        bandColumns: getComputedStyle(band.querySelector(".station-list")).gridTemplateColumns.split(" ").length
      };
    });
    assert.equal(docked.frameDock, "side");
    assert.equal(docked.bandInsideSide, true);
    assert.notEqual(docked.cue, "none");
    assert.ok(docked.bandColumns <= 2);
    assert.equal(docked.railVisible, true);
    assert.equal(docked.railInsidePrimary, true);
    assert.deepEqual(docked.leaderStations, ["N01", "N02", "N04", "N06"]);

    const picked = await page.evaluate(async () => {
      const frame = document.querySelector(".survey-frame");
      frame.querySelector('.leader-rail button[data-station="N06"]').click();
      for (let frameId = 0; frameId < 4; frameId += 1) await new Promise(requestAnimationFrame);
      const bandEntry = frame.querySelector('.side-slot .station-list button[data-station="N06"]');
      const leaderEntry = frame.querySelector('.leader-rail button[data-station="N06"]');
      const jump = document.querySelector('[data-field="station-jump"]');
      return {
        bandPressed: bandEntry.getAttribute("aria-pressed"),
        leaderPressed: leaderEntry.getAttribute("aria-pressed"),
        jump: jump.value,
        noteTitle: frame.querySelector(".note-title").textContent
      };
    });
    assert.deepEqual(picked, {
      bandPressed: "true",
      leaderPressed: "true",
      jump: "N06",
      noteTitle: "K0+129 末段复核"
    });

    const undocked = await page.evaluate(async () => {
      document.querySelector('[data-action="dock"]').click();
      for (let frameId = 0; frameId < 4; frameId += 1) await new Promise(requestAnimationFrame);
      const frame = document.querySelector(".survey-frame");
      const entry = frame.querySelector('.primary-slot .station-list button[data-station="N06"]');
      return {
        railVisible: frame.querySelector(".leader-rail").checkVisibility(),
        bandBackPrimary: Boolean(frame.querySelector(".primary-slot .annotation-band")),
        stillSelected: entry.getAttribute("aria-pressed"),
        jump: document.querySelector('[data-field="station-jump"]').value
      };
    });
    assert.equal(undocked.railVisible, false);
    assert.equal(undocked.bandBackPrimary, true);
    assert.equal(undocked.stillSelected, "true");
    assert.equal(undocked.jump, "N06");
  });

  await context.test("workbench composes a real standalone print document lazily", async () => {
    await page.evaluate(() => document.querySelector('[data-action="proof"]').click());
    await waitFor(() => page.evaluate(() => Boolean(document.querySelector(".paper-document"))));
    const { data } = await page.cdp.send("Page.printToPDF", { preferCSSPageSize: true });
    assert.match(Buffer.from(data, "base64").toString("ascii", 0, 8), /^%PDF-/);
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("[data-proof-group]")].map(item =>
      item.dataset.proofGroup)), ["drawing", "side"]);
    const archive = await page.evaluate(() => [...document.querySelectorAll("[data-proof-group]")].map(region => ({
      group: region.dataset.proofGroup,
      stations: [...region.querySelectorAll(".print-notes tbody th")].map(cell => cell.textContent)
    })));
    assert.deepEqual(archive, [
      { group: "drawing", stations: ["K0+020", "K0+042", "K0+088", "K0+129"] },
      { group: "side", stations: ["K0+064", "K0+106"] }
    ]);
  });
  assert.deepEqual(page.errors, []);
});
