// The GitHub credential on the page: its Make step (the repositories it serves, then the token sign-in),
// its Settings face (repositories, sign-in again, a test against GitHub), and the push approval's yes/no form.
// A configuration kind: its things shape what sessions may reach, shared through their place. The token
// itself is never drawn, asked for in a plain field, or read back here — Auth's form asks for it, the vault
// keeps it.
import { Button, Field, Form, Stack, Text, TextArea } from "@earendil-works/elanor-react";
import { defineFacet, type InputOf, Translations } from "@earendil-works/pi-roam/v1";
import type { AttemptId } from "@earendil-works/pi-roam/v1/auth";
import {
	ErrorLine,
	KeyIcon,
	type MakeProps,
	type RequestFormProps,
	RowHeading,
	RowList,
	RowNote,
	requestForm,
	type ThingViewProps,
	thingPage,
	useAction,
	useMakeState,
	useMessages,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { SignInForm, SignInResume } from "@earendil-works/pi-roam/v1/web/auth";
import { useState } from "react";
import { CredentialKind, PushApproval } from "./contract.ts";
import { messages } from "./messages.ts";
import { GITHUB_FLOW } from "./own.ts";
import styles from "./push-approval.module.css";

export default defineFacet((_host, self) => {
	thingPage(self, CredentialKind, {
		title: messages.message("kindTitle"),
		icon: KeyIcon,
		configuration: true,
		views: [],
		make: { component: GitHubMake },
		settings: { component: CredentialSettings, read: ["repos", "login", "hasToken"] },
	});
	// The push gate's question: buttons big enough to hit without looking — a person's tap decides, never a voice.
	requestForm(self, PushApproval, PushApprovalForm);
	self.contribute(Translations, messages.translations);
});

/** The repositories from a textarea's lines: trimmed, blanks dropped. */
function reposOf(text: string): string[] {
	return text
		.split("\n")
		.map((line) => line.trim())
		.filter((line) => line !== "");
}

/** The push approval: the exact commits and files, with buttons big enough to hit without looking. A person's tap decides, never a voice — safety actions keep physical consent even in hands-free sessions. */
function PushApprovalForm({
	input,
	answer,
	canAnswer,
	pending,
}: RequestFormProps<{ readonly summary: string }, { readonly allow: boolean }>) {
	return (
		<div className={styles.approval}>
			<p className={styles.approvalText}>{input.summary}</p>
			<div className={styles.approvalButtons}>
				<button
					type="button"
					className={styles.approve}
					disabled={!canAnswer || pending}
					onClick={() => void answer({ allow: true })}
				>
					Approve push
				</button>
				<button
					type="button"
					className={styles.deny}
					disabled={!canAnswer || pending}
					onClick={() => void answer({ allow: false })}
				>
					Deny
				</button>
			</div>
		</div>
	);
}

/** Making a credential: the repositories it will serve, and a token signed in here (only this form's attempt enables Make). */
function GitHubMake({ onState, blocked }: MakeProps<InputOf<typeof CredentialKind>>) {
	const { t } = useMessages(messages);
	const [done, setDone] = useState<AttemptId | undefined>(undefined);
	const [text, setText] = useState("");
	useMakeState(
		onState,
		() =>
			done === undefined
				? { kind: "missing", line: t("finishSignIn") }
				: { kind: "ready", input: { repos: reposOf(text), attempt: done } },
		[done, text, t],
	);
	return (
		<div inert={blocked}>
			<Stack align="stretch" gap="medium">
				<Field.Root>
					<Field.Label>{t("repos")}</Field.Label>
					<TextArea
						data-github-repos=""
						onChange={(event) => setText(event.currentTarget.value)}
						placeholder={"owner/repo"}
						rows={3}
						value={text}
					/>
				</Field.Root>
				<RowNote>{t("reposHint")}</RowNote>
				<SignInResume value="started-here">
					<SignInForm
						flow={GITHUB_FLOW}
						name="GitHub"
						onDone={setDone}
						onUndone={() => setDone(undefined)}
						press="choices"
					/>
				</SignInResume>
			</Stack>
		</div>
	);
}

/** A credential's Settings: its sign-in, its repositories, and a test of the token against GitHub. */
function CredentialSettings({ held }: ThingViewProps<typeof CredentialKind, ["repos", "login", "hasToken"]>) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const configure = held.can.configure;
	const signIn = held.can.signIn;
	const [draft, setDraft] = useState<string | undefined>(undefined);
	const [tested, setTested] = useState<string | undefined>(undefined);
	const reposText = draft ?? held.data.repos.join("\n");
	return (
		<Stack gap="medium">
			<RowList>
				<ValueRow
					label={t("token")}
					value={
						<Text data-github-login="">
							{held.data.hasToken ? t("signedInAs", held.data.login || "…") : t("noTokenYet")}
						</Text>
					}
				/>
			</RowList>
			{configure !== undefined ? (
				<Form
					onSubmit={(event) => {
						event.preventDefault();
						void action.run(async (ctx) => {
							await configure.setRepos({ repos: reposOf(reposText) }, ctx);
							setDraft(undefined);
						});
					}}
				>
					<Stack align="stretch" gap="small">
						<RowHeading>{t("repos")}</RowHeading>
						<TextArea
							data-github-repos=""
							onChange={(event) => setDraft(event.currentTarget.value)}
							placeholder={"owner/repo"}
							rows={3}
							value={reposText}
						/>
						<RowNote>{t("reposHint")}</RowNote>
					</Stack>
					<Stack align="start" gap="small">
						<Button data-github-save-repos="" pending={action.pending} type="submit">
							{t("saveRepos")}
						</Button>
					</Stack>
				</Form>
			) : null}
			{configure !== undefined ? (
				<Stack gap="small">
					<Button
						data-github-test=""
						pending={action.pending}
						onClick={() =>
							void action.run(async (ctx) => {
								const result = await configure.test({}, ctx);
								setTested(
									result.login === ""
										? t("testRefused")
										: `${t("signedInAs", result.login)} · ${result.repos.map((r) => `${r.repo}: ${r.ok ? "✓" : "✗"}`).join(" · ")}`,
								);
							})
						}
					>
						{t("testToken")}
					</Button>
					{tested === undefined ? null : <RowNote>{tested}</RowNote>}
				</Stack>
			) : null}
			{signIn === undefined ? null : (
				<SignInForm
					Icon={KeyIcon}
					flow={GITHUB_FLOW}
					label={t("signInAgain")}
					name="GitHub"
					onDone={(attempt) => void action.run((ctx) => signIn.signInAgain({ attempt }, ctx))}
					press="row"
				/>
			)}
			<ErrorLine text={action.error} />
		</Stack>
	);
}
