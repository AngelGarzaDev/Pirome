// The Dockhand approvals plugin on the page: the rules kind's title, icon and Settings part (no view of its own: a
// place's Settings shows it), the approval request's form (a yes or no, the default form for an answer of one
// boolean), and its texts. The card shows under the gated call and in the Inbox of the people who may answer.
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { LockIcon, requestForm, thingPage } from "@earendil-works/pi-roam/v1/web";
import { DockhandApproval, RulesKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { RulesSettings, SETTINGS_READ } from "./rules-settings.tsx";

export default defineFacet((_host, self) => {
	thingPage(self, RulesKind, {
		title: messages.message("kindTitle"),
		icon: LockIcon,
		views: [],
		configuration: true,
		settings: { component: RulesSettings, read: SETTINGS_READ },
	});
	requestForm(self, DockhandApproval);
	self.contribute(Translations, messages.translations);
});
