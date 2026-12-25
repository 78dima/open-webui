<script lang="ts">
	import { setContext } from 'svelte';
	import { writable } from 'svelte/store';
	import ConfirmDialog from '../../src/lib/components/common/ConfirmDialog.svelte';
	import {
		eventConfirmResult,
		eventConfirmState,
		type EventConfirmState
	} from '../../src/lib/custom/eventConfirmation';

	setContext('i18n', writable({ t: (key: string) => key }));

	let show = false;
	let state: EventConfirmState = eventConfirmState('confirmation');
	let resolver: ((value: unknown) => void) | null = null;

	(window as any).openEventDialog = (
		type: 'confirmation' | 'input',
		data: Record<string, any> = {}
	) =>
		new Promise((resolve) => {
			resolver = resolve;
			state = eventConfirmState(type, data);
			show = true;
		});
</script>

<ConfirmDialog
	bind:show
	title={state.title}
	message={state.message}
	input={state.input}
	inputPlaceholder={state.inputPlaceholder}
	inputValue={state.inputValue}
	inputType={state.inputType}
	inputOptions={state.inputOptions}
	on:confirm={(e) => {
		resolver?.(eventConfirmResult(state.input, e.detail));
		resolver = null;
	}}
	on:cancel={() => {
		resolver?.(false);
		resolver = null;
	}}
/>
