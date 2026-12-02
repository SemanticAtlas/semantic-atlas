import { Modal, TFile, type App } from 'obsidian';
import type { AnalysisResult } from '@semanticatlas/core';
import type SemanticAtlasPlugin from '../main';
import type { LandscapeGroups, LandscapeColour } from '../analysis/landscape-groups';
import type { TimeDetails } from '../analysis/time-details';

export interface TimeDetailContext {
	result: AnalysisResult;
	groups: LandscapeGroups;
	mode: LandscapeColour;
	details: TimeDetails;
	group?: number | undefined;
	period?: string | null | undefined;
}

/** Read-only explanation of a group, period, or their intersection. */
export class TimeDetailModal extends Modal {
	constructor(app: App, private readonly plugin: SemanticAtlasPlugin, private readonly context: TimeDetailContext) { super(app); }

	override onOpen(): void {
		const t = this.plugin.t;
		const { groups, mode, result, details, group, period: selectedPeriod } = this.context;
		const name = groups.groups.find((item) => item.id === group)?.name;
		const period = selectedPeriod === null ? t('time.undated') : selectedPeriod;
		this.setTitle(name && period ? t('time.detail.intersection', { group: name, period }) : name ?? period ?? t('time.caption'));
		const ids = details.notes(group, selectedPeriod);
		this.contentEl.createEl('p', { text: t('time.detail.count', { count: ids.length }) });
		this.contentEl.createEl('p', { cls: 'semantic-atlas-message', text: t('time.detail.filtered') });
		if (group !== undefined && mode === 'cluster') {
			const cluster = result.clusters.find((item) => item.id === group);
			if (cluster) {
				if (cluster.terms.length) this.contentEl.createEl('p', { text: t('time.detail.terms', { terms: cluster.terms.join(', ') }) });
				this.contentEl.createEl('p', { text: t('clusters.stability', { percent: Math.round(cluster.stability * 100) }) });
			}
		}
		if (group === undefined && selectedPeriod !== undefined) {
			const breakdown = this.contentEl.createEl('ul');
			for (const entry of groups.groups) {
				const count = details.notes(entry.id, selectedPeriod).length;
				if (count) breakdown.createEl('li', { text: t('time.detail.breakdown', { group: entry.name, count }) });
			}
		}
		const list = this.contentEl.createEl('ul');
		const sorted = ids.map((id) => ({ id, file: this.app.vault.getFileByPath(id) }))
			.sort((a, b) => (a.file?.basename ?? a.id).localeCompare(b.file?.basename ?? b.id) || a.id.localeCompare(b.id));
		for (const { id, file } of sorted) {
			const item = list.createEl('li');
			const link = item.createEl('a', { cls: 'internal-link', text: file?.basename ?? id, href: '#' });
			link.title = id;
			link.addEventListener('click', (event) => {
				event.preventDefault();
				if (!(file instanceof TFile)) return;
				this.close();
				void this.app.workspace.getLeaf(event.ctrlKey || event.metaKey).openFile(file);
			});
		}
		if (!ids.length) this.contentEl.createEl('p', { text: t('time.detail.empty') });
	}
	override onClose(): void { this.contentEl.empty(); }
}
