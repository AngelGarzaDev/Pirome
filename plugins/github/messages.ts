// The plugin's texts people read: its ticks' labels, its kind's title, its settings' words (English and German,
// as every plugin's texts are).

import { githubPlugin } from "./plugin.ts";

export const messages = githubPlugin.messages({
	en: {
		kindTitle: "GitHub credential",
		tickRead: "Read",
		tickConfigure: "Configure",
		tickSignIn: "Sign in",
		tickUse: "Use",
		signInMethod: "Personal access token",
		needToken: "Sign in with a GitHub token first.",
		noToken: "This credential has no token. Sign in again in its Settings.",
		repoNotPaired: (repo: string) =>
			`This credential is not paired with ${repo}. Pair it in the credential's Settings.`,
		badRepo: "Write repositories as owner/repo (a fine-grained token is scoped to its repositories).",
		badBranch: "Only main and agent/<name>-<task> branches can be pushed, and only as fast-forwards.",
		pushTitle: "Push to GitHub?",
		approvePush: "Approve push",
		deny: "Deny",
		tokenNotHeld: "The sign-in did not hold a token. Sign in again.",
		tokenUnreadable: "The stored token could not be read. Sign in again.",
		prNeedsHead: "Opening a pull request needs its head branch.",
		proposalGone: "That proposal is gone or has expired. Propose the push again.",
		unreachable: "GitHub could not be reached. Try again in a moment.",
		answeredStatus: (status: string, detail: string) =>
			`GitHub answered ${status} (${detail}). The token may lack access, or the repository may not exist.`,
		notJson: "GitHub answered something that was not JSON.",
		tokenRejected:
			"GitHub did not accept that token. Check it has access to the repositories (a fine-grained token names them), then try again.",
		tokenUnknown: "GitHub did not say whose token that is. Try again.",
		bundleHeads: (ref: string, list: string, branch: string) =>
			`The bundle must contain only ${ref}; it contains: ${list}. Make a fresh bundle of ${branch} alone.`,
		movedOn: (repo: string, branch: string) =>
			`${repo} (${branch}) has moved on GitHub since this branch left it. Fetch and rebase in the checkout, make a fresh bundle, and propose again. Nothing was pushed.`,
		noHistory: (repo: string, branch: string, main: string) =>
			`${repo} (${branch}) shares no history with ${main} that this proposal can read. Start the branch from ${main} (or make a full-branch bundle) and propose again. Nothing was pushed.`,
		scopeFailed: (repo: string, main: string, detail: string) =>
			`${repo}: could not read ${main} to scope this first push (${detail}). Nothing was pushed.`,
		gitFailed: (detail: string) => `git failed: ${detail}`,
		unsafeRemote: "This repository's address would not take the token safely. Nothing was pushed.",
		finishSignIn: "Paste a token to continue",
		repos: "Repositories",
		reposHint:
			"One owner/repo per line. A fine-grained token only reaches the repositories it was made for; pair only those.",
		token: "Token",
		signedInAs: (login: string) => `Signed in as ${login}`,
		noTokenYet: "No token signed in",
		saveRepos: "Save repositories",
		testToken: "Test token",
		testRefused: "GitHub refused this token. Sign in again.",
		signInAgain: "Sign in again",
	},
	de: {
		kindTitle: "GitHub-Zugangsdaten",
		tickRead: "Lesen",
		tickConfigure: "Konfigurieren",
		tickSignIn: "Anmelden",
		tickUse: "Verwenden",
		signInMethod: "Persönliches Zugriffstoken",
		needToken: "Melde dich zuerst mit einem GitHub-Token an.",
		noToken: "Diese Zugangsdaten haben kein Token. Melde dich in den Einstellungen erneut an.",
		repoNotPaired: (repo: string) =>
			`Diese Zugangsdaten sind nicht mit ${repo} verbunden. Verbinde sie in den Einstellungen der Zugangsdaten.`,
		badRepo: "Repositories als owner/repo schreiben (ein fein abgestuftes Token gilt nur für seine Repositories).",
		badBranch: "Nur main und agent/<name>-<task>-Branches können gepusht werden, und nur als Fast-Forward.",
		pushTitle: "Zu GitHub pushen?",
		approvePush: "Push freigeben",
		deny: "Ablehnen",
		tokenNotHeld: "Die Anmeldung enthielt kein Token. Melde dich erneut an.",
		tokenUnreadable: "Das gespeicherte Token konnte nicht gelesen werden. Melde dich erneut an.",
		prNeedsHead: "Zum Öffnen einer Pull-Anfrage fehlt der Head-Branch.",
		proposalGone: "Dieser Vorschlag ist weg oder abgelaufen. Schlage den Push erneut vor.",
		unreachable: "GitHub konnte nicht erreicht werden. Versuche es gleich erneut.",
		answeredStatus: (status: string, detail: string) =>
			`GitHub antwortete mit ${status} (${detail}). Dem Token fehlt möglicherweise der Zugriff, oder das Repository existiert nicht.`,
		notJson: "GitHub antwortete mit etwas, das kein JSON war.",
		tokenRejected:
			"GitHub hat dieses Token nicht akzeptiert. Prüfe, ob es Zugriff auf die Repositories hat (ein fein abgestuftes Token nennt sie), und versuche es dann erneut.",
		tokenUnknown: "GitHub sagte nicht, wessen Token das ist. Versuche es erneut.",
		bundleHeads: (ref: string, list: string, branch: string) =>
			`Das Bundle darf nur ${ref} enthalten; es enthält: ${list}. Erstelle ein frisches Bundle nur von ${branch}.`,
		movedOn: (repo: string, branch: string) =>
			`${repo} (${branch}) hat sich auf GitHub bewegt, seit dieser Branch ihn verlassen hat. Hole die Änderungen im Checkout, basiere neu, erstelle ein frisches Bundle und schlage den Push erneut vor. Nichts wurde gepusht.`,
		noHistory: (repo: string, branch: string, main: string) =>
			`${repo} (${branch}) teilt keine Geschichte mit ${main}, die dieser Vorschlag lesen könnte. Beginne den Branch von ${main} (oder erstelle ein Bundle des ganzen Branch) und schlage ihn erneut vor. Nichts wurde gepusht.`,
		scopeFailed: (repo: string, main: string, detail: string) =>
			`${repo}: ${main} konnte nicht gelesen werden, um diesen ersten Push zu begrenzen (${detail}). Nichts wurde gepusht.`,
		gitFailed: (detail: string) => `git failed: ${detail}`,
		unsafeRemote: "Die Adresse dieses Repositorys würde das Token nicht sicher annehmen. Nichts wurde gepusht.",
		finishSignIn: "Füge ein Token ein, um fortzufahren",
		repos: "Repositories",
		reposHint:
			"Ein owner/repo pro Zeile. Ein fein abgestuftes Token erreicht nur die Repositories, für die es erstellt wurde.",
		token: "Token",
		signedInAs: (login: string) => `Angemeldet als ${login}`,
		noTokenYet: "Kein Token angemeldet",
		saveRepos: "Repositories speichern",
		testToken: "Token testen",
		testRefused: "GitHub hat dieses Token abgelehnt. Melde dich erneut an.",
		signInAgain: "Erneut anmelden",
	},
});
