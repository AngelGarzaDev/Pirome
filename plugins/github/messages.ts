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
		pushWaiting: "Waiting for a person to approve the push",
		testing: "Checking the token against GitHub…",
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
		pushWaiting: "Wartet auf eine freigebende Person",
		testing: "Das Token wird bei GitHub geprüft…",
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
