import { NOX_PV } from '../state';

export class NoxCanvasModule {
	hud: any;
	render: any;
	update: any;
	constructor() {
		if (this.constructor === NoxCanvasModule) {
			throw new Error('[NoxCanvasModule] Object of Abstract Class cannot be created');
		}
	}
}

/**
 *
 * @param {NoxCanvasModule} module
 */
export const addModule = (module: NoxCanvasModule) => {
	if (!(module instanceof NoxCanvasModule)) {
		throw new Error('[addModule] given module does not extends NoxCanvasModule.');
	}

	if (typeof module.update === 'function') NOX_PV.updateModules.push(module);

	if (typeof module.render === 'function') NOX_PV.renderingModules.push(module);

	if (typeof module.hud === 'function') NOX_PV.hudModules.push(module);

	NOX_PV.modules.push(module);
};
