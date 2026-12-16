export type SessionName = 'Sydney' | 'Tokyo' | 'London' | 'New York';

export type MarketCategory = 'Forex' | 'Gold' | 'Indices' | 'Cryptocurrency';

export interface MarketRecommendation {
  category: MarketCategory;
  instruments: string[];
  reason: string;
}

export interface SessionMarketData {
  session: SessionName;
  description: string;
  recommendations: MarketRecommendation[];
}

export const marketRecommendations: SessionMarketData[] = [
  {
    session: 'Sydney',
    description:
      'The Sydney session opens the trading day with lighter liquidity, often setting the early tone for Asia-Pacific markets.',
    recommendations: [
      {
        category: 'Forex',
        instruments: ['AUD/USD', 'AUD/JPY', 'NZD/USD'],
        reason:
          'AUD and NZD pairs are often more active during Sydney hours as regional economic news and local market flows influence price movement.',
      },
      {
        category: 'Gold',
        instruments: ['XAU/USD'],
        reason:
          'Gold can be worth watching as early-session sentiment and U.S. dollar moves begin to shape direction ahead of larger sessions.',
      },
      {
        category: 'Indices',
        instruments: ['ASX 200'],
        reason:
          'The ASX 200 reflects Australian equity sentiment and can provide context for broader risk appetite in the Asia-Pacific open.',
      },
      {
        category: 'Cryptocurrency',
        instruments: ['BTC/USD', 'ETH/USD'],
        reason:
          'Crypto trades around the clock, so BTC and ETH can help gauge early risk sentiment before major European and U.S. sessions begin.',
      },
    ],
  },
  {
    session: 'Tokyo',
    description:
      'The Tokyo session brings stronger Asia-Pacific participation, with increased activity in yen pairs and regional equity markets.',
    recommendations: [
      {
        category: 'Forex',
        instruments: ['USD/JPY', 'AUD/JPY', 'EUR/JPY'],
        reason:
          'JPY crosses commonly see higher activity during Tokyo hours as Japanese market flows and regional data influence currency pricing.',
      },
      {
        category: 'Gold',
        instruments: ['XAU/USD'],
        reason:
          'Gold remains useful to monitor for shifts in safe-haven demand and reactions to currency moves during Asian trading hours.',
      },
      {
        category: 'Indices',
        instruments: ['Nikkei 225', 'Hang Seng'],
        reason:
          'Nikkei 225 and Hang Seng are key regional benchmarks that can signal equity momentum and risk mood across Asian markets.',
      },
      {
        category: 'Cryptocurrency',
        instruments: ['BTC/USD', 'ETH/USD'],
        reason:
          'BTC and ETH can show notable moves during active Asian hours, offering a view of ongoing crypto market participation.',
      },
    ],
  },
  {
    session: 'London',
    description:
      'The London session is typically the most liquid part of the day, driving strong movement in European currencies, gold, and major indices.',
    recommendations: [
      {
        category: 'Forex',
        instruments: ['EUR/USD', 'GBP/USD', 'EUR/GBP'],
        reason:
          'European majors and crosses often see increased volume in London hours, making these pairs common watchlist candidates for session volatility.',
      },
      {
        category: 'Gold',
        instruments: ['XAU/USD'],
        reason:
          'Gold frequently becomes more active during London trading as liquidity rises and traders react to European and pre-U.S. market developments.',
      },
      {
        category: 'Indices',
        instruments: ['DAX', 'FTSE 100'],
        reason:
          'DAX and FTSE 100 track major European equity markets and can reflect regional economic sentiment during peak European hours.',
      },
      {
        category: 'Cryptocurrency',
        instruments: ['BTC/USD', 'ETH/USD'],
        reason:
          'BTC and ETH can experience liquidity-driven moves as European participants enter the market alongside existing global crypto activity.',
      },
    ],
  },
  {
    session: 'New York',
    description:
      'The New York session brings heavy U.S. market participation, often shaping direction in dollar pairs, gold, equities, and crypto.',
    recommendations: [
      {
        category: 'Forex',
        instruments: ['EUR/USD', 'GBP/USD', 'USD/CAD'],
        reason:
          'Major USD pairs are closely watched during New York hours because U.S. economic releases and dollar flows can drive significant movement.',
      },
      {
        category: 'Gold',
        instruments: ['XAU/USD'],
        reason:
          'Gold often reacts to U.S. data, Treasury yields, and dollar strength, making it a key instrument to monitor in the New York session.',
      },
      {
        category: 'Indices',
        instruments: ['S&P 500', 'Nasdaq 100', 'Dow Jones'],
        reason:
          'U.S. equity indices are central to New York session sentiment and can influence broader risk-on or risk-off behavior across markets.',
      },
      {
        category: 'Cryptocurrency',
        instruments: ['BTC/USD', 'ETH/USD'],
        reason:
          'BTC and ETH can see increased momentum when U.S. market participation rises, making them useful for tracking crypto risk sentiment.',
      },
    ],
  },
];
