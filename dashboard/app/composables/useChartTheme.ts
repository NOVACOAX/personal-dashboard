import type { EChartsOption } from 'echarts'

// Bumped by <Echart> whenever the theme changes. css() reads it, so any computed option that
// calls css() (directly or through base()/axis()) re-evaluates on a theme change.
const themeVersion = ref(0)
export const bumpChartTheme = () => { themeVersion.value++ }

/** Shared chart style from chart-gallery.html: tooltip, axis and font, coloured by the CSS tokens. */
export function useChartTheme() {
  /** Computed value of a CSS custom property on <html>; '' on the server. */
  function css(name: string): string {
    void themeVersion.value
    if (typeof document === 'undefined') return ''
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  }

  function base(): EChartsOption {
    return {
      textStyle: { fontFamily: css('--font'), color: css('--text-muted') },
      tooltip: {
        confine: true, // a tooltip never runs past the chart, so it can't widen the page on a phone
        backgroundColor: css('--panel'),
        borderColor: css('--line'),
        textStyle: { color: css('--text'), fontFamily: css('--font'), fontSize: 12 },
        extraCssText: 'box-shadow:0 8px 24px rgb(0 0 0 / 25%);border-radius:8px;',
      },
      grid: { left: 44, right: 16, top: 30, bottom: 30 },
      animationDuration: 400,
    }
  }

  /** Shared axis look; spread into an xAxis/yAxis definition. */
  function axis() {
    return {
      axisLine: { lineStyle: { color: css('--line') } },
      axisTick: { show: false },
      axisLabel: { color: css('--text-muted') },
      splitLine: { lineStyle: { color: css('--line'), type: 'dashed' as const } },
    }
  }

  return { css, base, axis }
}
