/**
 * Customize Radar Modal
 * Modal for configuring priority levels and categories
 */

import { App, Modal, Setting } from "obsidian";
import type { RadarData, PriorityLevel, Category, BlipColorSettings } from "../types";
import { readBlipColorSettings } from "../data/radarSettings";
import { generateId } from "../utils/idGenerator";
import { MAX_BLIP_RADIUS, MIN_BLIP_RADIUS, MAX_BLIP_FONT_SIZE, MIN_BLIP_FONT_SIZE } from "../constants";
import { fillColorSwatches } from "../utils/colorSwatches";

const MAX_PRIORITY_LEVELS = 8;
const MAX_CATEGORIES = 8;

const MAX_PRIORITY_NAME_LENGTH = 15;
const MAX_CATEGORY_NAME_LENGTH = 35;
const MIN_PRIORITY_LEVELS = 1;
const MIN_CATEGORIES = 3;

export interface CustomizeRadarModalOptions {
	onPrioritiesChanged: (levels: PriorityLevel[]) => void;
	onCategoriesChanged: (categories: Category[]) => void;
	onBlipRadiusChanged: (blipRadius: number) => void;
	onBlipFontSizeChanged: (blipFontSize: number) => void;
	onBlipColorChanged: (color: string | undefined) => void;
	onBlipColorSettingsChanged: (settings: BlipColorSettings) => void;
}

export class CustomizeRadarModal extends Modal {
	private priorities: PriorityLevel[];
	private categories: Category[];
	private blipRadius: number;
	private blipFontSize: number;
	private blipColor: string | undefined;
	private blipColorSettings: BlipColorSettings;
	private options: CustomizeRadarModalOptions;

	constructor(
		app: App,
		radarData: RadarData,
		options: CustomizeRadarModalOptions
	) {
		super(app);
		// Work on deep copies so cancel doesn't affect live data
		this.priorities = radarData.priorityLevels.map((p) => ({ ...p }));
		this.categories = radarData.categories
			.map((c) => ({ ...c }))
			.sort((a, b) => (a.startAngle - 90 + 360) % 360 - (b.startAngle - 90 + 360) % 360);
		this.blipRadius = radarData.blipRadius;
		this.blipFontSize = radarData.blipFontSize;
		this.blipColor = radarData.blipColor;
		this.blipColorSettings = readBlipColorSettings(radarData.settings);
		this.options = options;
	}

	onOpen(): void {
		this.contentEl.createEl("h2", { text: "Customize radar" });
		this.refresh();
	}

	onClose(): void {
		this.contentEl.empty();
	}

	private refresh(): void {
		// Emptying the content collapses its height, which clamps the scroll
		// position. Remember it on every scrollable element up to the modal.
		const scrolled: [HTMLElement, number][] = [];
		for (let el: HTMLElement | null = this.contentEl; el; el = el.parentElement) {
			if (el.scrollTop > 0) scrolled.push([el, el.scrollTop]);
			if (el === this.modalEl) break;
		}

		// Keep the h2, re-render the rest
		const h2 = this.contentEl.querySelector("h2");
		this.contentEl.empty();
		if (h2) this.contentEl.appendChild(h2);

		this.renderBlipSection(this.contentEl);
		this.renderCategoriesSection(this.contentEl);
		this.renderPrioritiesSection(this.contentEl);

		for (const [el, top] of scrolled) el.scrollTop = top;
	}

	private renderPrioritiesSection(container: HTMLElement): void {
		container.createEl("h3", { text: "Priority levels" });
		container.createEl("p", {
			text: "Concentric rings of the radar. The innermost ring is the highest priority; outer rings are lower. Moving or adding levels will keep the blips in their right priorities.",
			cls: "radar-modal-section-desc",
		});

		const rows: HTMLElement[] = [];

		for (const priority of this.priorities) {
			let resetBtnEl: HTMLElement | null = null;

			const s = new Setting(container)
				.addExtraButton((btn) => {
					btn.setIcon("grip-vertical").setTooltip("Drag to reorder");
					btn.extraSettingsEl.addClass("radar-drag-handle");
				})
				.addText((text) =>
					text
						.setValue(priority.name)
						.setPlaceholder("Level name")
						.then((component) => {
							component.inputEl.maxLength = MAX_PRIORITY_NAME_LENGTH;
						})
						.onChange((value) => {
							const trimmedValue = value.slice(0, MAX_PRIORITY_NAME_LENGTH);
							priority.name = trimmedValue;
							if (trimmedValue !== value) {
								text.setValue(trimmedValue);
							}
							this.emitPriorities();
						})
				)
				.addExtraButton((btn) => {
					resetBtnEl = btn.extraSettingsEl;
					btn
						.setIcon("rotate-ccw")
						.setTooltip("Clear priority color")
						.onClick(() => {
							delete priority.color;
							this.emitPriorities();
							this.refresh();
						});
				})
				.addExtraButton((btn) =>
					btn
						.setIcon("trash")
						.setTooltip("Remove level")
						.setDisabled(this.priorities.length <= MIN_PRIORITY_LEVELS)
						.onClick(() => {
							this.priorities = this.priorities.filter((p) => p.id !== priority.id);
							this.redistributePriorityRadii();
							this.emitPriorities();
							this.refresh();
						})
				);

			const swatchContainer = s.controlEl.createDiv({ cls: "radar-color-swatches" });
			fillColorSwatches(
				swatchContainer,
				priority.color,
				(color) => {
					priority.color = color;
					this.emitPriorities();
				},
				() => this.refresh()
			);
			if (resetBtnEl) {
				s.controlEl.insertBefore(swatchContainer, resetBtnEl);
			}

			rows.push(s.settingEl);
		}

		this.setupDragAndDrop(rows, (from, to) => {
			const moved = this.priorities.splice(from, 1)[0]!;
			this.priorities.splice(from < to ? to - 1 : to, 0, moved);
			this.redistributePriorityRadii();
			this.emitPriorities();
			this.refresh();
		});

		new Setting(container).addButton((btn) =>
			btn
				.setButtonText("Add level")
				.setDisabled(this.priorities.length >= MAX_PRIORITY_LEVELS)
				.onClick(() => {
					this.priorities.push({ id: generateId(), name: "New level", maxRadius: 1 });
					this.redistributePriorityRadii();
					this.emitPriorities();
					this.refresh();
				})
		);
	}

	private renderCategoriesSection(container: HTMLElement): void {
		container.createEl("h3", { text: "Categories" });
		container.createEl("p", {
			text: "Segments that divide the radar. Moving or adding categories will keep the blips in their right category. Renderization starts at 90 degree angle and goes counter-clockwise.",
			cls: "radar-modal-section-desc",
		});

		const rows: HTMLElement[] = [];

		for (const category of this.categories) {
			let resetBtnEl: HTMLElement | null = null;

			const s = new Setting(container)
				.addExtraButton((btn) => {
					btn.setIcon("grip-vertical").setTooltip("Drag to reorder");
					btn.extraSettingsEl.addClass("radar-drag-handle");
				})
				.addText((text) =>
					text
						.setValue(category.name)
						.setPlaceholder("Category name")
						.then((component) => {
							component.inputEl.maxLength = MAX_CATEGORY_NAME_LENGTH;
						})
						.onChange((value) => {
							const trimmedValue = value.slice(0, MAX_CATEGORY_NAME_LENGTH);
							category.name = trimmedValue;
							if (trimmedValue !== value) {
								text.setValue(trimmedValue);
							}
							this.emitCategories();
						})
				)
				.addExtraButton((btn) => {
					resetBtnEl = btn.extraSettingsEl;
					btn
						.setIcon("rotate-ccw")
						.setTooltip("Clear category color")
						.onClick(() => {
							delete category.color;
							this.emitCategories();
							this.refresh();
						});
				})
				.addExtraButton((btn) =>
					btn
						.setIcon("trash")
						.setTooltip("Remove category")
						.setDisabled(this.categories.length <= MIN_CATEGORIES)
						.onClick(() => {
							this.categories = this.categories.filter((c) => c.id !== category.id);
							this.redistributeCategoryAngles();
							this.emitCategories();
							this.refresh();
						})
				);

			// Insert color swatches before the reset button
			const swatchContainer = s.controlEl.createDiv({ cls: "radar-color-swatches" });
			fillColorSwatches(
				swatchContainer,
				category.color,
				(color) => {
					category.color = color;
					this.emitCategories();
				},
				() => this.refresh()
			);
			if (resetBtnEl) {
				s.controlEl.insertBefore(swatchContainer, resetBtnEl);
			}

			rows.push(s.settingEl);
		}

		this.setupDragAndDrop(rows, (from, to) => {
			const moved = this.categories.splice(from, 1)[0]!;
			this.categories.splice(from < to ? to - 1 : to, 0, moved);
			this.redistributeCategoryAngles();
			this.emitCategories();
			this.refresh();
		});

		new Setting(container).addButton((btn) =>
			btn
				.setButtonText("Add category")
				.setDisabled(this.categories.length >= MAX_CATEGORIES)
				.onClick(() => {
					this.categories.push({ id: generateId(), name: "", startAngle: 0 });
					this.redistributeCategoryAngles();
					this.emitCategories();
					this.refresh();
				})
		);
	}

	private renderBlipSection(container: HTMLElement): void {
		container.createEl("h3", { text: "Blips" });
		container.createEl("p", {
			text: "Items placed on the radar. Each blip represents a note or a piece of text.",
			cls: "radar-modal-section-desc",
		});

		new Setting(container)
			.setName("Blip size")
			.setDesc(`Radius of blip circles in pixels (${MIN_BLIP_RADIUS}-${MAX_BLIP_RADIUS})`)
			.addSlider((slider) =>
				slider
					.setLimits(MIN_BLIP_RADIUS, MAX_BLIP_RADIUS, 1)
					.setValue(this.blipRadius)
					.onChange((value) => {
						this.blipRadius = value;
						this.options.onBlipRadiusChanged(value);
					})
			);

		new Setting(container)
			.setName("Blip font size")
			.setDesc(`Font size for blip names in pixels (${MIN_BLIP_FONT_SIZE}-${MAX_BLIP_FONT_SIZE})`)
			.addSlider((slider) =>
				slider
					.setLimits(MIN_BLIP_FONT_SIZE, MAX_BLIP_FONT_SIZE, 1)
					.setValue(this.blipFontSize)
					.onChange((value) => {
						this.blipFontSize = value;
						this.options.onBlipFontSizeChanged(value);
					})
			);

		let resetBtnEl: HTMLElement | null = null;
		const colorSetting = new Setting(container)
			.setName("Blip color")
			.setDesc("Default color for all blips (uses accent color when unset)")
			.addExtraButton((btn) => {
				resetBtnEl = btn.extraSettingsEl;
				btn
					.setIcon("rotate-ccw")
					.setTooltip("Reset to accent color")
					.onClick(() => {
						this.blipColor = undefined;
						this.options.onBlipColorChanged(undefined);
						this.refresh();
					});
			});

		const swatchContainer = colorSetting.controlEl.createDiv({ cls: "radar-color-swatches" });
		fillColorSwatches(
			swatchContainer,
			this.blipColor,
			(color) => {
				this.blipColor = color;
				this.options.onBlipColorChanged(color);
			},
			() => this.refresh()
		);
		if (resetBtnEl) {
			colorSetting.controlEl.insertBefore(swatchContainer, resetBtnEl);
		}

		this.renderDynamicColorSettings(container);
	}

	/**
	 * Toggles to color note blips from their note's frontmatter property or tags.
	 * Precedence: property → tag → blip color → default blip color.
	 */
	private renderDynamicColorSettings(container: HTMLElement): void {
		const notify = () => this.options.onBlipColorSettingsChanged({ ...this.blipColorSettings });

		new Setting(container)
			.setName("Blip color from property")
			.setDesc("Color note blips from a frontmatter property holding a hex code or color name. Takes precedence over tags.")
			.addToggle((toggle) =>
				toggle.setValue(this.blipColorSettings.blipColorByProperty).onChange((value) => {
					this.blipColorSettings.blipColorByProperty = value;
					notify();
					this.refresh();
				})
			);

		if (this.blipColorSettings.blipColorByProperty) {
			new Setting(container)
				.setName("Color property name")
				.setDesc("Frontmatter property to read the color from. Example values: #a882ff, a882ff or purple")
				.addText((text) =>
					text
						.setPlaceholder("Color")
						.setValue(this.blipColorSettings.blipColorByPropertyName)
						.onChange((value) => {
							this.blipColorSettings.blipColorByPropertyName = value.trim();
							notify();
						})
				);
		}

		new Setting(container)
			.setName("Blip color from tag")
			.setDesc("Color note blips from a tag holding a hex code or color name, such as #fb464c or #red")
			.addToggle((toggle) =>
				toggle.setValue(this.blipColorSettings.blipColorByTag).onChange((value) => {
					this.blipColorSettings.blipColorByTag = value;
					notify();
				})
			);
	}

	private setupDragAndDrop(rows: HTMLElement[], onReorder: (from: number, to: number) => void): void {
		let dragSrcIndex: number | null = null;

		rows.forEach((row, i) => {
			row.draggable = true;

			row.addEventListener("dragstart", (e) => {
				dragSrcIndex = i;
				e.dataTransfer?.setData("text/plain", String(i));
				window.setTimeout(() => row.addClass("radar-drag-source"), 0);
			});

			row.addEventListener("dragend", () => {
				row.removeClass("radar-drag-source");
				rows.forEach((r) => r.removeClass("radar-drag-over"));
				dragSrcIndex = null;
			});

			row.addEventListener("dragenter", (e) => {
				e.preventDefault();
				if (dragSrcIndex !== null && dragSrcIndex !== i) {
					rows.forEach((r) => r.removeClass("radar-drag-over"));
					row.addClass("radar-drag-over");
				}
			});

			row.addEventListener("dragover", (e) => {
				e.preventDefault();
			});

			row.addEventListener("drop", (e) => {
				e.preventDefault();
				rows.forEach((r) => r.removeClass("radar-drag-over"));
				if (dragSrcIndex !== null && dragSrcIndex !== i) {
					onReorder(dragSrcIndex, i);
				}
			});
		});
	}

	/**
	 * Send fresh copies so the radar never holds the modal's working objects:
	 * otherwise the next in-place edit here would also change the radar's
	 * "old" layout, and blips would no longer follow their level/category.
	 */
	private emitPriorities(): void {
		this.options.onPrioritiesChanged(this.priorities.map((p) => ({ ...p })));
	}

	private emitCategories(): void {
		this.options.onCategoriesChanged(this.categories.map((c) => ({ ...c })));
	}

	private redistributePriorityRadii(): void {
		const n = this.priorities.length;
		this.priorities.forEach((p, i) => {
			p.maxRadius = (i + 1) / n;
		});
	}

	private redistributeCategoryAngles(): void {
		const n = this.categories.length;
		if (n === 0) return;
		const step = 360 / n;
		this.categories.forEach((c, i) => {
			c.startAngle = (90 + i * step) % 360;
		});
	}
}
