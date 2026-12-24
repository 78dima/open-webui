import { mount } from 'svelte';
import { get } from 'svelte/store';
import Hello from '../../src/lib/components/custom/Hello.svelte';
import { chatId, config, mobile, models, resultMessage, showSidebar, user } from './stores';
import '../../src/custom.css';

const target = document.querySelector('#app')!;
mount(Hello, { target });

const search = location.search;

if (search === '?brand') {
	const { default: BrandHarness } = await import('./BrandHarness.svelte');
	mount(BrandHarness, { target });
} else if (search === '?start') {
	const { default: StartHarness } = await import('./StartHarness.svelte');
	mount(StartHarness, { target });
} else if (search === '?result') {
	const { default: ResultHarness } = await import('./ResultHarness.svelte');
	mount(ResultHarness, { target });
} else if (search === '?visibility') {
	const { default: VisibilityHarness } = await import('./VisibilityHarness.svelte');
	mount(VisibilityHarness, { target });
} else if (search === '?tool-status') {
	const { default: ToolStatusHarness } = await import('./ToolStatusHarness.svelte');
	mount(ToolStatusHarness, { target });
} else if (
	search.startsWith('?casepage=') ||
	search.startsWith('?casesheet=') ||
	search.startsWith('?caseref=')
) {
	const { default: CasePageHarness } = await import('./CasePageHarness.svelte');
	mount(CasePageHarness, { target });
} else if (search.startsWith('?case') && !search.startsWith('?cases-link')) {
	const { default: CaseHarness } = await import('./CaseHarness.svelte');
	mount(CaseHarness, { target });
} else if (search === '?cases-link') {
	const { default: CasesLink } = await import('../../src/lib/components/custom/CasesLink.svelte');
	mount(CasesLink, { target });
} else if (search === '?cases-link=rail') {
	const { default: CasesLink } = await import('../../src/lib/components/custom/CasesLink.svelte');
	mount(CasesLink, { target, props: { variant: 'rail' } });
} else if (search.startsWith('?file-unread')) {
	const { default: FileUnread } = await import('../../src/lib/components/custom/FileUnread.svelte');
	mount(FileUnread, {
		target,
		props: { error: search === '?file-unread' ? 'Docling: файл не разобран' : '' }
	});
} else if (search === '?settings-design') {
	const { default: SettingsDesignHarness } = await import('./SettingsDesignHarness.svelte');
	mount(SettingsDesignHarness, { target });
} else if (search === '?event-confirm') {
	const { default: EventConfirmHarness } = await import('./EventConfirmHarness.svelte');
	mount(EventConfirmHarness, { target });
} else if (search === '?move-to-new-folder') {
	const { default: MoveToNewFolderHarness } = await import('./MoveToNewFolderHarness.svelte');
	mount(MoveToNewFolderHarness, { target });
}

(window as any).setModels = (value: { id: string }[]) => models.set(value);
(window as any).setMessage = (value: unknown) => resultMessage.set(value);
(window as any).setUser = (value: unknown) => user.set(value);
(window as any).sidebar = {
	mobile: (on: boolean) => mobile.set(on),
	state: () => ({ shown: get(showSidebar), chat: get(chatId) })
};
(window as any).setConfig = (value: unknown) => config.set(value);
