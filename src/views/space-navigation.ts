import { type SpaceView, type ViewState } from '@semanticatlas/core';
import { OrbitGizmo, type Orientation } from '@semanticatlas/orbit-gizmo';
import type { Translate } from '../i18n';
import { SPACE_APPEARANCES, SPACE_LIGHTING, SPACE_PROJECTIONS, type SpaceDisplay } from './space-display';

const DISPLAY_LABELS = {
	perspective: 'space.projection.perspective', orthographic: 'space.projection.orthographic',
	interior: 'space.lighting.interior', exterior: 'space.lighting.exterior', zenith: 'space.lighting.zenith',
	auto: 'space.appearance.auto', dark: 'space.appearance.dark', light: 'space.appearance.light',
} as const;

export const SPACE_WIDGETS = ['cube', 'axes', 'sphere'] as const;
export type SpaceWidget = (typeof SPACE_WIDGETS)[number];
const WIDGET_LABELS = { cube: 'space.widget.cube', axes: 'space.widget.axes', sphere: 'space.widget.sphere' } as const;

export function readSpaceWidget(value: unknown): SpaceWidget {
	return SPACE_WIDGETS.find((widget) => widget === value) ?? 'cube';
}

export function spaceOrientation(state: ViewState): Orientation {
	if (state.kind !== 'space' || !('target' in state.camera)) throw new Error('Expected a 3D space view');
	return { yaw: state.camera.yaw, pitch: state.camera.pitch };
}

export function setSpaceOrientation(state: ViewState, orientation: Orientation): ViewState {
	if (state.kind !== 'space' || !('target' in state.camera)) throw new Error('Expected a 3D space view');
	return { ...state, camera: { ...state.camera, ...orientation } };
}

/** Adapts the reusable orbit widget to SpaceView and adds explorer-specific controls. */
export class SpaceNavigation {
	private readonly root: HTMLElement;
	private gizmo: OrbitGizmo | null = null;
	private readonly createGizmo: () => OrbitGizmo;
	private variant: SpaceWidget;
	private widgetInput: HTMLSelectElement | null = null;
	private widgetHint: HTMLElement | null = null;
	private readonly hasControls: boolean;
	private visible = false;
	private readonly win: Window;
	private readonly schedule: () => void;
	private readonly environmentButtons = new Map<'grid' | 'stars', HTMLButtonElement>();
	private readonly displayInputs = new Map<keyof SpaceDisplay, HTMLSelectElement | HTMLInputElement>();
	private exposureOutput: HTMLOutputElement | null = null;
	private shadowInput: HTMLInputElement | null = null;
	private displayValues: SpaceDisplay | null = null;
	private frame: number | null = null;
	private end = 0;

	constructor(
		private readonly host: HTMLElement,
		private readonly view: SpaceView,
		t: Translate,
		environment?: { values: { grid: boolean; stars: boolean }; change: (key: 'grid' | 'stars', value: boolean) => void },
		display?: { values: SpaceDisplay; change: (values: SpaceDisplay) => void },
		visible = true,
		widget?: { value: SpaceWidget; change: (value: SpaceWidget) => void },
	) {
		this.win = host.ownerDocument.defaultView!;
		this.variant = widget?.value ?? 'cube';
		const initial = spaceOrientation(view.getViewState());
		this.root = host.createDiv({ cls: 'semantic-atlas-space-navigation' });
		if (widget) {
			const label = this.root.createEl('label', { cls: 'semantic-atlas-space-widget', text: t('space.widget') });
			const input = label.createEl('select');
			this.widgetInput = input;
			for (const option of SPACE_WIDGETS) input.createEl('option', { value: option, text: t(WIDGET_LABELS[option]) });
			input.value = this.variant;
			this.widgetHint = label.createEl('small', { text: t('space.widgetHidden') });
			input.addEventListener('change', () => {
				const value = SPACE_WIDGETS.find((option) => option === input.value);
				if (value === undefined) return;
				this.setWidgetVariant(value);
				widget.change(value);
			});
		}
		const widgetHost = this.root.createDiv();
		this.hasControls = Boolean(environment || display || widget);
		this.createGizmo = () => new OrbitGizmo(widgetHost, {
			variant: this.variant,
			getOrientation: () => spaceOrientation(view.getViewState()),
			setOrientation: (orientation, options) => view.setViewState(setSpaceOrientation(view.getViewState(), orientation), options),
			home: () => {
				view.fitAll();
				const state = view.getViewState();
				const current = spaceOrientation(state);
				const delta = Math.atan2(Math.sin(initial.yaw - current.yaw), Math.cos(initial.yaw - current.yaw));
				view.setViewState(setSpaceOrientation(state, { yaw: current.yaw + delta, pitch: initial.pitch }), { animate: true });
			},
			labels: {
				navigation: t('space.navigation'), help: t(this.variant === 'cube' ? 'space.cubeHelp' : 'space.axesHelp'), home: t('space.home'),
				rotateLeft: t('space.rotateLeft'), rotateRight: t('space.rotateRight'),
				front: t('space.direction.front'), back: t('space.direction.back'),
				left: t('space.direction.left'), right: t('space.direction.right'),
				top: t('space.direction.top'), bottom: t('space.direction.bottom'),
			},
		});
		if (environment) {
			const toggles = this.root.createDiv({ cls: 'semantic-atlas-space-directions' });
			for (const key of ['grid', 'stars'] as const) {
				const button = toggles.createEl('button', { text: t(`space.${key}`), attr: { 'aria-pressed': String(environment.values[key]) } });
				this.environmentButtons.set(key, button);
				button.addEventListener('click', () => {
					const value = button.getAttribute('aria-pressed') !== 'true';
					button.setAttribute('aria-pressed', String(value));
					environment.change(key, value);
				});
			}
		}
		if (display) {
			const details = this.root.createEl('details', { cls: 'semantic-atlas-space-display' });
			details.createEl('summary', { text: t('space.display') });
			const values = { ...display.values };
			this.displayValues = values;
			const select = <K extends 'projection' | 'lighting' | 'appearance'>(key: K, options: readonly SpaceDisplay[K][]): void => {
				const label = details.createEl('label', { text: t(`space.${key}`) });
				const input = label.createEl('select');
				for (const option of options) input.createEl('option', { value: option, text: t(DISPLAY_LABELS[option]) });
				input.value = values[key];
				this.displayInputs.set(key, input);
				input.addEventListener('change', () => {
					const selected = options.find((option) => option === input.value);
					if (selected === undefined) return;
					values[key] = selected;
					display.change({ ...values });
				});
			};
			select('projection', SPACE_PROJECTIONS);
			select('lighting', SPACE_LIGHTING);
			select('appearance', SPACE_APPEARANCES);
			const shadowLabel = details.createEl('label', { text: t('space.shadows') });
			const shadows = shadowLabel.createEl('input', { type: 'checkbox' });
			this.shadowInput = shadows;
			shadows.checked = values.shadows;
			shadows.addEventListener('change', () => {
				values.shadows = shadows.checked;
				display.change({ ...values });
			});
			const label = details.createEl('label', { text: t('space.exposure') });
			const output = label.createEl('output', { text: values.exposure.toFixed(2) });
			this.exposureOutput = output;
			const input = label.createEl('input', { type: 'range', attr: { min: '0.25', max: '2', step: '0.05' } });
			input.value = String(values.exposure);
			this.displayInputs.set('exposure', input);
			input.addEventListener('input', () => {
				values.exposure = Number(input.value);
				output.setText(values.exposure.toFixed(2));
				display.change({ ...values });
			});
		}
		this.schedule = () => this.updateFor(30);
		this.setWidgetVisible(visible);
	}

	setWidgetVariant(variant: SpaceWidget): void {
		if (this.widgetInput) this.widgetInput.value = variant;
		if (variant === this.variant) return;
		this.variant = variant;
		if (this.visible) {
			this.gizmo?.dispose();
			this.gizmo = this.createGizmo();
			this.updateFor(30);
		}
	}

	setWidgetVisible(visible: boolean): void {
		this.root.hidden = !visible && !this.hasControls;
		if (this.widgetHint) this.widgetHint.hidden = visible;
		if (this.visible === visible) return;
		this.visible = visible;
		if (visible) {
			this.gizmo = this.createGizmo();
			for (const name of ['pointermove', 'wheel', 'keydown'] as const) this.host.addEventListener(name, this.schedule, true);
			this.updateFor(30);
		} else {
			if (this.frame !== null) this.win.cancelAnimationFrame(this.frame);
			this.frame = null;
			this.end = 0;
			for (const name of ['pointermove', 'wheel', 'keydown'] as const) this.host.removeEventListener(name, this.schedule, true);
			this.gizmo?.dispose();
			this.gizmo = null;
		}
	}

	setEnvironment(values: { grid: boolean; stars: boolean }): void {
		for (const [key, button] of this.environmentButtons) button.setAttribute('aria-pressed', String(values[key]));
	}

	setDisplay(values: SpaceDisplay): void {
		if (this.displayValues) Object.assign(this.displayValues, values);
		for (const [key, input] of this.displayInputs) input.value = String(values[key]);
		if (this.shadowInput) this.shadowInput.checked = values.shadows;
		this.exposureOutput?.setText(values.exposure.toFixed(2));
	}

	updateFor(milliseconds = 30): void {
		if (!this.visible) return;
		this.end = Math.max(this.end, this.win.performance.now() + milliseconds);
		if (this.frame !== null) return;
		const draw = (): void => {
			this.frame = null;
			this.gizmo?.refresh();
			if (this.win.performance.now() < this.end) this.frame = this.win.requestAnimationFrame(draw);
		};
		this.frame = this.win.requestAnimationFrame(draw);
	}

	dispose(): void {
		this.setWidgetVisible(false);
		this.root.remove();
	}
}
