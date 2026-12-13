# Buy the Dip: filtro diario

Es el filtro elegido por Bernardo, no una transcripción mecánica del [video de Humbled Trader](https://www.youtube.com/watch?v=VfJnF7c4yIk). No modela entrada, rentabilidad, salida ni envío de órdenes.

- Watchlist editable de hasta 20 símbolos. Los precargados son ejemplos, no recomendaciones ni cobertura de todo el mercado.
- Market cap estrictamente mayor a US$500 M (referencia actual de Massive); cierre por encima de la SMA de los últimos 200 cierres, incluida la rueda evaluada.
- Las tres últimas ruedas de referencia deben tener velas disponibles y cierre inferior a apertura; un doji no es rojo.
- Buscar un mínimo local dentro de las 20 ruedas previas al cierre evaluado. Debe ser estrictamente menor que los dos mínimos anteriores y los dos posteriores. Las dos ruedas de confirmación deben preceder a toda la racha roja.
- Elegir el soporte vigente más cercano por debajo o al nivel del cierre. Un cierre posterior por debajo invalida ese apoyo; una mecha intradía no. Tolerancia editable (por defecto 1%).
- Se usa la última rueda disponible de SPY como calendario; antes de las 17:00 de Nueva York no se evalúa la fecha actual. OHLC split-adjusted de Massive. No se reemplaza información faltante por estimaciones.
- Una prueba histórica futura requiere market cap point-in-time, universo histórico y reglas de entrada/salida; este módulo todavía no mide rendimiento.
