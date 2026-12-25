export type EventConfirmOption = { label?: string; value: string } | string;

export interface EventConfirmState {
	input: boolean;
	title: string;
	message: string;
	inputPlaceholder: string;
	inputValue: string;
	inputType: string;
	inputOptions: EventConfirmOption[];
}

export function eventConfirmState(
	type: 'confirmation' | 'input',
	data: Record<string, any> = {}
): EventConfirmState {
	if (type === 'input') {
		return {
			input: true,
			title: data?.title ?? '',
			message: data?.message ?? '',
			inputPlaceholder: data?.placeholder ?? '',
			inputValue: data?.value ?? '',
			inputType: data?.input?.type ?? data?.type ?? '',
			inputOptions: data?.input?.options ?? data?.options ?? []
		};
	}
	return {
		input: false,
		title: data?.title ?? '',
		message: data?.message ?? '',
		inputPlaceholder: '',
		inputValue: '',
		inputType: '',
		inputOptions: []
	};
}

export function eventConfirmResult(input: boolean, detail: unknown): unknown {
	return input ? detail : true;
}
