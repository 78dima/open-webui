<script lang="ts">
	// ai-dvokat: пункт «Дела» в левой панели чата — ведёт на страницы «Дел» (/case). Виден, когда включён
	// выключатель дела (`custom_ui.case === true`) и сервис подтвердил, что «Дела» открыты этому юристу (группа
	// выпуска; `caseAccess` — один вопрос за сеанс, без ответа пункта нет, чат не ждёт). Вид — как у соседних пунктов
	// панели (это часть чата, не «Г»).
	import { goto } from '$app/navigation';
	import { chatId, config, mobile, showSidebar, user } from '$lib/stores';
	import { caseAccess } from '$lib/custom/case/access';
	import ru from '$lib/custom/locales/ru-RU.json';
	import Tooltip from '$lib/components/common/Tooltip.svelte';
	import Folder from '$lib/components/icons/Folder.svelte';
	import Plus from '$lib/components/layout/Sidebar/icons/Plus.svelte';

	/** rail — свёрнутая панель (значок с подсказкой), full — развёрнутая (значок и слово). */
	export let variant: 'rail' | 'full' = 'full';
	export let onAddFolder: (() => void) | null = null;

	let allowed = false;
	$: enabled = $config?.custom_ui?.case === true;
	$: if (enabled && $user) {
		void caseAccess($config?.custom_ui, { userId: $user?.id }).then((yes) => (allowed = yes));
	} else {
		allowed = false;
	}
	// Как у соседних пунктов панели (`itemClickHandler` в Sidebar.svelte): переход не меняет состояние панели —
	// свёрнутая остаётся свёрнутой (нажатие не доходит до полосы, которая разворачивает панель), а на телефоне
	// панель после перехода закрыта, чтобы не лежать поверх страницы (ревью 20.11).
	const leave = () => {
		chatId.set('');
		if ($mobile) showSidebar.set(false);
	};
	const railClick = (e: MouseEvent) => {
		e.stopImmediatePropagation();
		e.preventDefault();
		void goto('/case');
		leave();
	};
</script>

{#if enabled && allowed}
	{#if variant === 'rail'}
		<div>
			<Tooltip content={ru.case_page.sidebar} placement="right">
				<a
					class=" cursor-pointer flex h-7.5 w-8 items-center justify-center transition group"
					href="/case"
					draggable="false"
					aria-label={ru.case_page.sidebar}
					data-testid="custom-cases-link"
					on:click={railClick}
				>
					<div
						class="self-center flex size-[calc(30px*var(--app-text-scale,1))] items-center justify-center rounded-xl transition group-hover:bg-base-100 dark:group-hover:bg-base-900"
					>
						<Folder className="size-4" strokeWidth="1.5" />
					</div>
				</a>
			</Tooltip>
		</div>
	{:else}
		<div
			class="{onAddFolder
				? 'ps-1 pe-1.5'
				: 'px-1'} flex items-center gap-0.5 text-base-700 dark:text-base-300"
		>
			<a
				id="sidebar-cases-button"
				class="group flex flex-1 min-w-0 items-center space-x-2 rounded-xl h-7.5 px-2 hover:bg-base-100 dark:hover:bg-base-900 transition outline-none"
				href="/case"
				draggable="false"
				aria-label={ru.case_page.sidebar}
				data-testid="custom-cases-link"
				on:click={leave}
			>
				<div class="self-center flex size-4 shrink-0 items-center justify-center">
					<Folder className="size-4" strokeWidth="1.5" />
				</div>
				<div class="flex flex-1 min-w-0 self-center translate-y-[0.5px]">
					<div class="self-center truncate text-[0.8125rem] leading-5">{ru.case_page.sidebar}</div>
				</div>
			</a>
			{#if onAddFolder}
				<Tooltip content={ru.case_page.add_folder} className="flex shrink-0">
					<button
						type="button"
						class="flex items-center justify-center w-7 h-7 rounded-lg text-base-300 hover:text-base-500 hover:bg-base-100 dark:text-base-600 dark:hover:text-base-400 dark:hover:bg-base-900 transition-colors duration-100"
						aria-label={ru.case_page.add_folder}
						data-testid="custom-cases-add-folder"
						on:click={(e) => {
							e.stopPropagation();
							onAddFolder?.();
						}}
					>
						<Plus className="size-3.5" />
					</button>
				</Tooltip>
			{/if}
		</div>
	{/if}
{/if}
