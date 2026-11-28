/** Only loaded when an expert climate graph is actually requested. */
import * as echarts from 'echarts/core';
import {BarChart,LineChart} from 'echarts/charts';
import {GridComponent,TooltipComponent,LegendComponent} from 'echarts/components';
import {SVGRenderer} from 'echarts/renderers';
echarts.use([BarChart,LineChart,GridComponent,TooltipComponent,LegendComponent,SVGRenderer]);
export const chartEngine=echarts;
