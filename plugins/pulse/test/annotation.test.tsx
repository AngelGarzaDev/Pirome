// The blocked annotation on page stand-ins (`/v1/testing/page`): stamping a blocked session pulses its
// own rail-row line only — never the shared places list, another row, or a level below it. The regression
// this pins: an idle blocked session draws no status mark, and the finder once climbed ancestors looking
// for any mark, escaping the row and pulsing every project folder and padlock in the rail.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { annotateBlockedRows } from "../web.tsx";

let page: PageStandIns | null = null;

afterEach(async () => {
	await page?.close(context);
	page = null;
});

/** The rail as the coding app draws it: items, each one line (lead, link, end), a level nested below a place. */
function Rail() {
	return (
		<ul>
			<li data-coding-item="place">
				<div>
					<span>
						<svg aria-hidden="true" />
					</span>
					<a data-coding-row="place" href="/row">
						<span>Homelab</span>
					</a>
					<span>
						<svg aria-hidden="true" />
					</span>
				</div>
				<ul>
					<li data-coding-item="blocked">
						<div>
							<button aria-expanded="false" type="button">
								<span>
									<svg aria-hidden="true" />
								</span>
							</button>
							<a data-coding-row="blocked" href="/row">
								<span>Blocked idle</span>
							</a>
							<span>
								<span data-coding-status="" />
							</span>
						</div>
					</li>
					<li data-coding-item="blocked-below">
						<div>
							<button aria-expanded="false" type="button">
								<span>
									<svg aria-hidden="true" />
								</span>
							</button>
							<a data-coding-row="blocked-below" href="/row">
								<span>Below blocked</span>
							</a>
							<span>
								<span data-coding-status="">
									<span data-session-mark="working" role="img">
										<span>comet</span>
									</span>
								</span>
							</span>
						</div>
					</li>
				</ul>
			</li>
			<li data-coding-item="other">
				<div>
					<button aria-expanded="true" type="button">
						<span>
							<svg aria-hidden="true" />
						</span>
					</button>
					<a data-coding-row="other" href="/row">
						<span>Other working</span>
					</a>
					<span>
						<span data-coding-status="">
							<span data-session-mark="working" role="img">
								<span>comet</span>
							</span>
						</span>
					</span>
				</div>
			</li>
		</ul>
	);
}

/** The one line the stamp landed on, by the class nothing else in the fixture carries. */
function stampedLine(): Element {
	const lines = [...document.querySelectorAll("[data-coding-item] > div")];
	const stamped = lines.filter((line) => line.classList.length > 0);
	assert.equal(stamped.length, 1, "exactly one row line is stamped");
	return stamped[0]!;
}

it("stamps only an idle blocked session's own line, clearing the last pass", async () => {
	page = await pageStandIns({}, context);
	page.render(<Rail />);
	await page.screen.findByText("Blocked idle");

	// The idle blocked session (no mark in its row): its own line, and nothing above or below it.
	annotateBlockedRows(new Set(["blocked"]), undefined);
	const line = stampedLine();
	assert.equal(line.querySelector("[data-coding-row]")?.getAttribute("data-coding-row"), "blocked");
	const stamp = line.classList[0]!;
	assert.equal(document.querySelectorAll(`.${stamp}`).length, 1);
	for (const sel of ["ul", "li", "[data-coding-item='place'] > div", "[data-coding-item='blocked-below'] > div"]) {
		const el = document.querySelector(sel);
		assert.ok(el !== null && !el.classList.contains(stamp), `${sel} stays unstamped`);
	}

	// A working blocked session: its line (its mark rides along inside it), still nothing shared.
	annotateBlockedRows(new Set(["other"]), undefined);
	assert.equal(stampedLine().querySelector("[data-coding-row]")?.getAttribute("data-coding-row"), "other");

	// Nothing blocked: the last pass's stamps are gone.
	annotateBlockedRows(new Set(), undefined);
	assert.equal(
		[...document.querySelectorAll("[data-coding-item] > div")].filter((el) => el.classList.length > 0).length,
		0,
	);
	assert.deepEqual(page.errors, []);
});

it("also stamps the marks when the blocked session is on screen", async () => {
	page = await pageStandIns({}, context);
	page.render(
		<>
			<Rail />
			<span data-session-mark="working" role="img">
				<span>header comet</span>
			</span>
			<ul>
				<li>
					<span data-session-mark="working" role="img">
						<span>plain list mark</span>
					</span>
				</li>
			</ul>
		</>,
	);
	await page.screen.findByText("header comet");
	await page.screen.findByText("plain list mark");

	annotateBlockedRows(new Set(["other"]), ids.workspace("other"));
	const line = stampedLine();
	const stamp = line.classList[0]!;
	// Its rail line, its rail mark and the header mark — and no other row's line or rail mark.
	assert.equal(document.querySelector("[data-coding-item='blocked'] > div")?.classList.contains(stamp), false);
	const marks = [...document.querySelectorAll("[data-session-mark]")];
	const stampedMarks = marks.filter((mark) => mark.classList.contains(stamp));
	assert.equal(stampedMarks.length, 2, "the focused session's rail mark and the header mark");
	assert.equal(
		marks.every(
			(mark) => mark.closest("[data-coding-item='blocked-below']") === null || !mark.classList.contains(stamp),
		),
		true,
		"another session's rail mark stays unstamped",
	);
	// A mark in some other list's plain item is neither the header mark nor the focused row's: unstamped.
	const plain = await page.screen.findByText("plain list mark");
	assert.equal(plain.closest("[data-session-mark]")?.classList.contains(stamp), false);
	assert.deepEqual(page.errors, []);
});
