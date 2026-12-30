<script lang="ts">
	import StaleNote from './StaleNote.svelte';
	// ai-dvokat: «Замена тома» (макет K-replace; опись § 2.12): чем повторно загруженный файл тома отличается от
	// прежнего — плитки счёта, листы добавленные, не найденные, изменённые, не сверенные; «Заменить файл тома» со
	// своим окном подтверждения (право записи). Ручки `GET …/deltas`, `POST …/deltas/<id>/replace-confirmed`.
	import { onDestroy } from 'svelte';
	import { get } from 'svelte/store';
	import { CaseApiError } from '$lib/custom/case/api';
	import type { CaseState } from '$lib/custom/case/casestore';
	import { SECTION_WORK, splitLabel, when, workWatcher } from '$lib/custom/case/casepage';
	import { createLoader } from '$lib/custom/case/loader';
	import { casePath, sheetHref, reasonText, volumeTitle } from '$lib/custom/case/sections';
	import { count, fmt } from '$lib/custom/case/strings';
	import { caseToast } from '$lib/custom/case/toast';
	import FormDialog from './FormDialog.svelte';
	import Icon from './Icon.svelte';

	export let state: CaseState;
	export let S: Record<string, any> = {};

	type Sheet = { page_id: number; label: string };
	type Side = Sheet & { start?: number; end?: number };
	type Pair = {
		old: Sheet;
		new: Sheet;
		counts?: { numeric?: number; maybe_ocr?: number } & Record<string, number>;
		more?: number;
		places?: { kind: string; old: Side; new: Side }[];
	};
	type Impact = {
		documents: number;
		edited_documents: number;
		facts: number;
		manual_facts: number;
		fact_continuations: number;
		deadlines: number;
		confirmed_deadlines: number;
		hidden_deadlines: number;
		text_edited_pages: number;
		unread_pages?: number;
	};
	type FileInfo = {
		file_id?: number | null;
		filename: string | null;
		pages: number;
		removed?: boolean;
		edited_documents?: number;
		created_at?: string | null;
	};
	type Delta = {
		id: number;
		volume_label: string | null;
		old: FileInfo;
		new: FileInfo;
		same: number;
		added: Sheet[];
		removed: Sheet[];
		changed: Pair[];
		unsure: Pair[];
		blind?: Pair[];
		noise?: { pages: number; numeric_pages: number } | null;
		noisy?: { new: Sheet }[];
		single_reading?: number;
		replaceable?: boolean;
		blocked?: string | null;
		revision?: string | null;
		impact?: Impact | null;
		replaced_at?: string | null;
		replaced_by?: string | null;
		replaced_by_name?: string | null;
	};

	type PendingVolume = { volume_id: number; label: string | null };
	const { boot, data } = state;
	const loader = createLoader(() =>
		state.api.get<{
			deltas: Delta[];
			pending_volumes?: PendingVolume[];
			pending_unassigned?: number;
		}>(casePath(state, '/deltas'))
	);
	const { data: answer, error } = loader;
	$: ($data, void loader.refresh());
	const watchWork = workWatcher(SECTION_WORK.copies, () => {
		loader.touch();
		void loader.refresh();
	});
	$: watchWork($data);
	onDestroy(() => loader.stop());
	$: deltas = $answer?.deltas ?? [];
	// Тома, в которых есть новый файл в чтении или в ожидании сверки копий — факт сервиса (`pending_volumes` ответа
	// `…/deltas`), без угадывания по числу файлов (Р-4). Прежний сервис поля не отдаёт — строки нет.
	$: pendingVolumes = !S.replace_reading ? [] : ($answer?.pending_volumes ?? []);
	// Н-11: читаются файлы без тома (том при загрузке не выбран) — это может быть повторная загрузка; факт сервиса
	$: unassigned = !S.replace_reading_unassigned ? 0 : ($answer?.pending_unassigned ?? 0);
	$: canWrite = !!$boot?.can_write;

	const CHIPS = 12; // листов в перечне до «ещё N»
	let opened = new Set<string>();
	const flip = (key: string) => {
		const next = new Set(opened);
		if (next.has(key)) next.delete(key);
		else next.add(key);
		opened = next;
	};
	const gone = (d: Delta) => !!d.replaced_at || !!d.old.removed;
	const tiles = (d: Delta) => [
		{ n: d.same, key: 'replace_tile_same', warn: false },
		{ n: d.added.length, key: 'replace_tile_added', warn: false },
		{ n: d.removed.length, key: 'replace_tile_removed', warn: d.removed.length > 0 },
		{ n: d.changed.length, key: 'replace_tile_changed', warn: d.changed.length > 0 },
		{
			n: d.unsure.length + (d.blind?.length ?? 0),
			key: 'replace_tile_unsure',
			warn: d.unsure.length + (d.blind?.length ?? 0) > 0
		}
	];
	const facts = (c: Pair) =>
		Object.keys(c.counts ?? {}).length
			? fmt(S.whatsnew_changed_facts, {
					n: (c.places?.length ?? 0) + (c.more ?? 0),
					numeric: c.counts?.numeric ?? 0,
					ocr: c.counts?.maybe_ocr ?? 0
				})
			: ''; // пара без сходства текста: расхождения не считались
	const placeHref = (pl: NonNullable<Pair['places']>[number]) => {
		const side = pl.kind === 'only_old' ? pl.old : pl.new;
		return sheetHref(state, side.page_id, `?hl=${side.start}-${side.end}`);
	};
	const labels = (list: Sheet[]) => list.map((x) => x.label).join('; ');
	const fileName = (f: FileInfo, other?: FileInfo | null) => {
		const base = f.filename || '—';
		if (other && f.filename && other.filename === f.filename && f.file_id) {
			const tag = S.whatsnew_replace_file_id
				? fmt(S.whatsnew_replace_file_id, { id: f.file_id })
				: `#${f.file_id}`;
			const at = f.created_at ? `, ${when(f.created_at)}` : '';
			return `${base} (${tag}${at})`;
		}
		return base;
	};

	let target: Delta | null = null;
	let targetRevision: string | null = null;
	let confirmOpen = false;
	// почему подтвердить уже нельзя: отчёт сменился под открытым окном или сервис отказал (отказ — своей строкой ошибки)
	let dialogStale: null | 'changed' | 'refused' = null;
	// Держим состояние выполняемой операции в разделе: FormDialog сбрасывает busy при закрытии (Esc / Отмена).
	let inflight: { deltaId: number; revision: string; token: number } | null = null;
	let opSeq = 0;
	let postState: null | 'replaced_refresh_failed' | 'refresh_failed' | 'unknown_refresh_failed' =
		null;
	let accessBlocked = false;

	$: if (confirmOpen && target && !inflight && !dialogStale) {
		const live = deltas.find((x) => x.id === target!.id);
		if (
			!live ||
			live.replaced_at ||
			!live.replaceable ||
			!live.revision ||
			live.revision !== targetRevision
		) {
			dialogStale = 'changed';
		}
	}

	const ask = (d: Delta) => {
		if (inflight || postState || accessBlocked || d.replaced_at || !d.replaceable || !d.revision) {
			return;
		}
		target = d;
		targetRevision = d.revision;
		dialogStale = null;
		confirmOpen = true;
	};

	async function retryRead() {
		await loader.refresh(true);
		const err = get(loader.error) as CaseApiError | null;
		if (!err) {
			const wasReplaced = postState === 'replaced_refresh_failed';
			postState = null;
			if (wasReplaced) caseToast(S.whatsnew_replace_done);
		} else if (err instanceof CaseApiError && (err.status === 403 || err.status === 404)) {
			accessBlocked = true;
		}
	}

	async function replace() {
		if (inflight || dialogStale || accessBlocked || !target || !targetRevision) return true;
		const op = { deltaId: target.id, revision: targetRevision, token: ++opSeq };
		inflight = op;
		try {
			await state.api.post(casePath(state, `/deltas/${op.deltaId}/replace-confirmed`), {
				expected_revision: op.revision
			});
			await loader.refresh(true);
			if (get(loader.error)) {
				postState = 'replaced_refresh_failed';
				confirmOpen = false;
				return;
			}
			postState = null;
			caseToast(S.whatsnew_replace_done);
			return;
		} catch (e) {
			const status = e instanceof CaseApiError ? e.status : -1;
			if (status === 403 || status === 404) {
				accessBlocked = true;
				await loader.refresh(true);
				dialogStale = 'refused';
				throw e;
			}
			if (status === 409 || status === 503) {
				await loader.refresh(true);
				if (get(loader.error)) postState = 'refresh_failed';
				dialogStale = 'refused';
				throw e;
			}
			// Неизвестный исход (обрыв, таймаут, 500): перечитываем, не повторяя POST автоматически.
			await loader.refresh(true);
			if (get(loader.error)) {
				postState = 'unknown_refresh_failed';
				dialogStale = 'refused';
				confirmOpen = false;
				return;
			}
			const after = get(answer)?.deltas?.find((x) => x.id === op.deltaId);
			if (after?.replaced_at) {
				postState = null;
				caseToast(S.whatsnew_replace_done);
				return;
			}
			dialogStale = 'refused';
			throw new Error(S.whatsnew_unknown_outcome || reasonText(S, e));
		} finally {
			if (inflight?.token === op.token) inflight = null;
		}
	}
	const groups = (d: Delta) =>
		[
			{
				id: 'changed',
				title: 'replace_changed_n',
				note: 'replace_changed_note',
				pairs: d.changed,
				blind: false
			},
			{
				id: 'unsure',
				title: 'replace_unsure_n',
				note: 'replace_unsure_note',
				pairs: d.unsure,
				blind: false
			},
			{
				id: 'blind',
				title: 'replace_blind_n',
				note: 'replace_blind_note',
				pairs: d.blind ?? [],
				blind: true
			}
		].filter((g) => g.pairs.length);
</script>

<p class="md lead">{S.replace_hint}</p>

{#if unassigned > 0}
	<div class="note i" role="status" data-testid="case-replace-unassigned">
		<Icon name="clock" klass="l" />
		<p>{fmt(S.replace_reading_unassigned, { n: unassigned })}</p>
	</div>
{/if}
{#if pendingVolumes.length}
	<div class="note i" role="status" data-testid="case-replace-reading">
		<Icon name="clock" klass="l" />
		<p>
			{fmt(S.replace_reading, {
				volumes: pendingVolumes.map((v) => volumeTitle(v.label, S)).join(', ')
			})}
		</p>
	</div>
{/if}

{#if inflight}
	<div class="note i" role="status" data-testid="case-replace-inflight">
		<Icon name="clock" klass="l" />
		<p>{S.whatsnew_replace_inflight}</p>
	</div>
{/if}
{#if postState && postState !== 'refresh_failed'}
	<div class="note" role="alert" data-testid="case-replace-refresh-alert">
		<Icon name="al" klass="l" />
		<div class="row sp g12 grow">
			<p>
				{postState === 'replaced_refresh_failed'
					? S.whatsnew_refresh_failed_after_replace
					: S.whatsnew_refresh_failed_unknown}
			</p>
			<button type="button" class="btn s" on:click={retryRead} data-testid="case-replace-retry-read"
				>{S.whatsnew_retry_read ?? S.retry}</button
			>
		</div>
	</div>
{/if}
{#if $error && $answer}<StaleNote {S} error={$error} retry={retryRead} />{/if}
{#if $error && !$answer}
	<section class="card" data-testid="case-replace-error">
		<div class="col g12 as">
			<span class="pill s"
				><Icon name="al" />{fmt(S.section_error, { detail: reasonText(S, $error) })}</span
			>
			<button type="button" class="btn big" on:click={() => loader.refresh(true)}>{S.retry}</button>
		</div>
	</section>
{:else if !$answer}
	<section class="card"><p class="mut" role="status">{S.loading}</p></section>
{:else if !deltas.length && (pendingVolumes.length || unassigned > 0)}
	<!-- сверки ещё нет, но файл тома в обработке: «томов нет» сказать нельзя — строка хода выше -->
{:else if !deltas.length}
	<section class="card" data-testid="case-replace-empty">
		<p class="mut">{S.whatsnew_empty}</p>
	</section>
{:else}
	{#each deltas as d (d.id)}
		{@const was = gone(d)}
		<section class="card g16" data-testid="case-delta">
			<div class="row sp g12 as">
				<div class="col g4 grow">
					<h2>{fmt(S.replace_head, { volume: d.volume_label || '—' })}</h2>
					<p class="md fg2 aw">
						<span class="b">{d.new.filename || '—'}</span>
						{S.replace_versus}
						<span class="b">{d.old.filename || '—'}</span>
					</p>
					<p class="sm mut">
						{fmt(S.whatsnew_counts, {
							same: d.same,
							old_pages: d.old.pages,
							new_pages: d.new.pages
						})}
					</p>
				</div>
				{#if !d.replaced_at && d.replaceable && canWrite && !accessBlocked}
					{#if d.revision}
						<button
							type="button"
							class="btn big p"
							disabled={!!inflight || !!postState}
							on:click={() => ask(d)}
							data-testid="case-replace">{S.whatsnew_replace}</button
						>
					{:else}
						<span class="sm mut" data-testid="case-replace-no-revision"
							>{S.whatsnew_replace_no_revision}</span
						>
					{/if}
				{/if}
			</div>
			<div class="tiles counts" data-testid="case-delta-tiles">
				{#each tiles(d) as t (t.key)}
					<div class="col ct" class:w={t.warn}>
						<span class="v b">{t.n}</span><span class="xs cap">{S[t.key]}</span>
					</div>
				{/each}
			</div>
			{#if !d.added.length && !d.removed.length && !d.changed.length && !d.unsure.length && !(d.blind ?? []).length}
				<p class="sm">{S.whatsnew_no_changes}</p>
			{/if}
			<div class="col">
				{#each [{ id: 'added', title: 'replace_added_n', list: d.added, plain: false }, { id: 'removed', title: 'replace_removed_n', list: d.removed, plain: was }] as g (g.id)}
					{#if g.list.length}
						{@const key = `${d.id}:${g.id}`}
						{@const shown = opened.has(key) ? g.list : g.list.slice(0, CHIPS)}
						<div class="li t" data-testid="case-delta-{g.id}">
							<div class="col g6 grow">
								<h3>{fmt(S[g.title], { n: g.list.length })}</h3>
								<div class="row g8">
									{#each shown as x (x.page_id)}
										{@const parts = splitLabel(x.label)}
										{#if g.plain}
											<span class="chipl" title={x.label}
												>{parts.main}{#if parts.file}<span class="fn gap">{parts.file}</span
													>{/if}</span
											>
										{:else}
											<a
												class="chipl"
												href={sheetHref(state, x.page_id)}
												title={x.label}
												target="_blank"
												rel="noopener"
												>{parts.main}{#if parts.file}<span class="fn gap">{parts.file}</span
													>{/if}</a
											>
										{/if}
									{/each}
									{#if g.list.length > shown.length}
										<button type="button" class="btn s" on:click={() => flip(key)}
											>{fmt(S.more_n, { n: g.list.length - shown.length })}</button
										>
									{/if}
								</div>
								{#if g.id === 'removed' && !d.replaced_at}<p class="sm mut">
										{S.replace_removed_note}
									</p>{/if}
							</div>
						</div>
					{/if}
				{/each}
				{#each groups(d) as g (g.id)}
					<div class="li t" data-testid="case-delta-{g.id}">
						<div class="col g6 grow">
							<h3>{fmt(S[g.title], { n: g.pairs.length })}</h3>
							<p class="sm mut">{S[g.note]}</p>
							{#each g.pairs as c, n (n)}
								{@const f = facts(c)}
								<div class="row g8 md">
									{#if was}<span>{c.old.label}</span>{:else}<a
											class="ref"
											href={sheetHref(state, c.old.page_id)}
											target="_blank"
											rel="noopener">{c.old.label}</a
										>{/if}
									<span>→</span>
									<a
										class="ref"
										href={sheetHref(state, c.new.page_id)}
										target="_blank"
										rel="noopener">{c.new.label}</a
									>
									{#if g.blind}
										<span class="pill w t"><Icon name="eye" />{S.replace_blind_pill}</span>
									{:else if f}
										<span class="fg2">— {f}</span>
										{#each (c.places ?? []).slice(0, 5) as pl, i (i)}
											<a class="chipl place" href={placeHref(pl)} target="_blank" rel="noopener"
												>{fmt(S.whatsnew_place, { n: i + 1 })}</a
											>
										{/each}
									{/if}
								</div>
							{/each}
						</div>
					</div>
				{/each}
				{#if d.noise?.pages}
					{@const key = `${d.id}:noise`}
					{@const shown = opened.has(key)}
					<div class="li t" data-testid="case-delta-noise">
						<button
							type="button"
							class="tg small"
							aria-expanded={shown}
							aria-label={shown ? S.collapse : S.expand}
							on:click={() => flip(key)}><Icon name={shown ? 'u' : 'd'} /></button
						>
						<div class="col g4 grow">
							<h3>
								{fmt(S.replace_noise_n, { sheets: count(d.noise.pages, S.sheets_count_forms) })}
							</h3>
							<p class="sm mut">
								{fmt(S.whatsnew_noise, { n: d.noise.pages, numeric: d.noise.numeric_pages })}
							</p>
							{#if shown && (d.noisy ?? []).length}
								<div class="row g8">
									<span class="sm mut">{S.whatsnew_noisy}</span>
									{#each d.noisy ?? [] as x (x.new.page_id)}
										<a
											class="chipl"
											href={sheetHref(state, x.new.page_id)}
											target="_blank"
											rel="noopener">{x.new.label}</a
										>
									{/each}
								</div>
							{/if}
						</div>
					</div>
				{/if}
			</div>
			{#if d.single_reading}
				<p class="sm mut">{fmt(S.copies_single_reading, { n: d.single_reading })}</p>
			{/if}
			{#if d.replaced_at}
				<p class="sm mut" data-testid="case-delta-replaced">
					{fmt(S.whatsnew_replaced, {
						when: when(d.replaced_at),
						who: d.replaced_by_name || d.replaced_by || ''
					})}
				</p>
			{:else if d.blocked && !d.old.removed && !d.new.removed}
				<p class="sm mut" data-testid="case-delta-blocked">{d.blocked}</p>
			{/if}
		</section>
	{/each}
{/if}

<FormDialog
	bind:open={confirmOpen}
	title={S.replace_confirm_title}
	{S}
	submit={dialogStale || !targetRevision || accessBlocked || !!inflight ? null : replace}
	submitText={S.whatsnew_replace}
	testid="case-replace-dialog"
>
	{#if target}
		<p class="md aw">
			{fmt(S.whatsnew_replace_confirm, {
				old_name: fileName(target.old, target.new),
				new_name: fileName(target.new, target.old)
			})}
		</p>
		{#if S.replace_links_note}
			<p class="md aw" data-testid="case-replace-links">
				{fmt(S.replace_links_note, { old_pages: target.old.pages, same: target.same })}
			</p>
		{/if}
		<p class="sm fg2">
			{fmt(S.whatsnew_replace_facts, {
				same: target.same,
				changed: target.changed.length,
				unsure: target.unsure.length
			})}
		</p>
		{#if dialogStale === 'changed'}
			<div class="note" role="alert" data-testid="case-replace-stale">
				<Icon name="al" klass="l" />
				<p>{S.whatsnew_dialog_stale}</p>
			</div>
		{/if}
		{#if target.removed.length || (target.blind ?? []).length || target.old.edited_documents || (target.impact && (target.impact.deadlines > 0 || target.impact.manual_facts > 0 || target.impact.text_edited_pages > 0 || target.impact.unread_pages))}
			<div class="note" data-testid="case-replace-impact">
				<Icon name="al" klass="l" />
				<div class="col g6">
					{#if target.removed.length}
						<p>
							{fmt(S.whatsnew_replace_removed, {
								n: target.removed.length,
								sheets: labels(target.removed)
							})}
						</p>
					{/if}
					{#if (target.blind ?? []).length}
						<p>
							{fmt(S.whatsnew_replace_blind, {
								n: (target.blind ?? []).length,
								sheets: labels((target.blind ?? []).map((x) => x.old))
							})}
						</p>
					{/if}
					{#if target.old.edited_documents}
						<p>{fmt(S.whatsnew_replace_edits, { n: target.old.edited_documents })}</p>
					{/if}
					{#if target.impact?.deadlines}
						<p>
							{target.impact.hidden_deadlines
								? fmt(S.whatsnew_replace_deadlines_hidden, {
										n: target.impact.deadlines,
										confirmed: target.impact.confirmed_deadlines,
										hidden: target.impact.hidden_deadlines
									})
								: fmt(S.whatsnew_replace_deadlines, {
										n: target.impact.deadlines,
										confirmed: target.impact.confirmed_deadlines
									})}
						</p>
					{/if}
					{#if target.impact?.manual_facts}
						<p>{fmt(S.whatsnew_replace_facts_manual, { n: target.impact.manual_facts })}</p>
					{/if}
					{#if target.impact?.text_edited_pages}
						<p>{fmt(S.whatsnew_replace_text_edits, { n: target.impact.text_edited_pages })}</p>
					{/if}
					{#if target.impact?.unread_pages}
						<p>{fmt(S.whatsnew_replace_unread, { n: target.impact.unread_pages })}</p>
					{/if}
				</div>
			</div>
		{/if}
	{/if}
</FormDialog>

<style>
	.lead {
		max-width: 700px;
		color: var(--muted2);
	}
	.counts {
		grid-template-columns: repeat(auto-fit, minmax(130px, 1fr));
	}
	.ct {
		padding: 12px 14px;
		border-radius: 12px;
		background: var(--soft);
	}
	.ct .v {
		font-size: 22px;
	}
	.ct .cap {
		color: var(--muted);
	}
	.ct.w {
		background: var(--warn-bg);
	}
	.ct.w .cap {
		color: var(--warn-fg);
	}
	.gap {
		margin-left: 6px;
	}
	.place {
		min-height: 30px;
	}
	.tg.small {
		flex-basis: 32px;
		height: 32px;
	}
	@media (max-width: 720px) {
		.tg.small {
			flex-basis: 44px;
			height: 44px;
		}
		.place {
			min-height: 44px;
		}
	}
</style>
