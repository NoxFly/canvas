/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

import type { EnhanceAppContext, Theme } from "vitepress";
import DefaultTheme from "vitepress/theme";
import "./fonts/fonts.css";
import HomePage from "./home/home-page.vue";

// The default theme for the guides; the home page (docs/index.md, layout: false) is its own component.
const theme: Theme = {
    extends: DefaultTheme,
    enhanceApp({ app }: EnhanceAppContext): void {
        app.component("HomePage", HomePage);
    },
};

export default theme;
