import type { EventCategory, GeoBounds, TimeFilter } from "@festita/shared";

export interface SeoCategoryEntry {
  slug: string;
  category: EventCategory;
  labelPt: string;
  pluralTitlePt: string;
  descriptionPt: string;
}

export interface SeoTimeEntry {
  slug: string;
  time: Exclude<TimeFilter, "all">;
  labelPt: string;
  headlineSuffixPt: string;
  descriptionPt: string;
}

export interface SeoCityEntry {
  slug: string;
  name: string;
  state: string;
  latitude: number;
  longitude: number;
  bounds: GeoBounds;
  descriptionPt: string;
}

export const SEO_CATEGORIES: readonly SeoCategoryEntry[] = [
  {
    slug: "musica",
    category: "music",
    labelPt: "Música",
    pluralTitlePt: "Shows e eventos de música",
    descriptionPt:
      "Descubra shows intimistas, rodas de samba, DJs, jam sessions e festas musicais abertas perto de você no Festita.",
  },
  {
    slug: "comida-e-bebida",
    category: "food_drink",
    labelPt: "Comida e bebida",
    pluralTitlePt: "Jantares, degustações e encontros gastronômicos",
    descriptionPt:
      "Encontre jantares colaborativos, degustações de vinho, cafés e encontros de comida e bebida perto de você.",
  },
  {
    slug: "ar-livre",
    category: "outdoors",
    labelPt: "Ar livre",
    pluralTitlePt: "Eventos ao ar livre, trilhas e piqueniques",
    descriptionPt:
      "Piqueniques em parques, trilhas, encontros no pôr do sol e atividades abertas ao ar livre na sua cidade.",
  },
  {
    slug: "esportes",
    category: "sports",
    labelPt: "Esportes",
    pluralTitlePt: "Corridas, treinos e esportes em grupo",
    descriptionPt:
      "Participe de clubes de corrida, peladas, pedaladas, yoga no parque e treinos abertos perto de você.",
  },
  {
    slug: "cultura",
    category: "culture",
    labelPt: "Cultura",
    pluralTitlePt: "Eventos culturais, arte, cinema e exposições",
    descriptionPt:
      "Cineclubes, oficinas criativas, saraus, exposições independentes e encontros culturais na sua região.",
  },
  {
    slug: "festa-em-casa",
    category: "house_party",
    labelPt: "Festa em casa",
    pluralTitlePt: "Festas em casa e encontros intimistas",
    descriptionPt:
      "Festas em casa, terraços e reuniões acolhedoras com endereço revelado apenas após confirmação de presença.",
  },
  {
    slug: "tech",
    category: "tech",
    labelPt: "Tech",
    pluralTitlePt: "Meetups de tecnologia, design e startups",
    descriptionPt:
      "Meetups de engenharia, produto, IA, design e comunidades tech para conhecer pessoas fora das telas.",
  },
  {
    slug: "comunidade",
    category: "community",
    labelPt: "Comunidade",
    pluralTitlePt: "Encontros de comunidade e voluntariado",
    descriptionPt:
      "Encontros de bairro, grupos de leitura, trocas de livros e eventos comunitários abertos perto de você.",
  },
] as const;

export const SEO_TIME_SLUGS: readonly SeoTimeEntry[] = [
  {
    slug: "hoje",
    time: "tonight",
    labelPt: "Hoje",
    headlineSuffixPt: "hoje",
    descriptionPt:
      "Veja o que está rolando hoje à noite perto de você e confirme presença em dois toques no Festita.",
  },
  {
    slug: "amanha",
    time: "tomorrow",
    labelPt: "Amanhã",
    headlineSuffixPt: "amanhã",
    descriptionPt:
      "Planeje seu dia com os melhores eventos abertos acontecendo amanhã perto de você.",
  },
  {
    slug: "fim-de-semana",
    time: "weekend",
    labelPt: "Fim de semana",
    headlineSuffixPt: "neste fim de semana",
    descriptionPt:
      "Descubra o que fazer neste fim de semana: shows, corridas, jantares e festas abertas perto de você.",
  },
  {
    slug: "esta-semana",
    time: "week",
    labelPt: "Esta semana",
    headlineSuffixPt: "esta semana",
    descriptionPt:
      "Confira a agenda de eventos abertos desta semana e veja quem já confirmou presença.",
  },
] as const;

export const SEO_CITIES: readonly SeoCityEntry[] = [
  {
    slug: "sao-paulo",
    name: "São Paulo",
    state: "SP",
    latitude: -23.5505,
    longitude: -46.6333,
    bounds: { north: -23.35, south: -23.82, east: -46.36, west: -46.83 },
    descriptionPt:
      "Descubra eventos abertos em São Paulo: shows em Pinheiros, festas na Vila Madalena, corridas no Ibirapuera, jantares e encontros perto de você.",
  },
  {
    slug: "rio-de-janeiro",
    name: "Rio de Janeiro",
    state: "RJ",
    latitude: -22.9068,
    longitude: -43.1729,
    bounds: { north: -22.74, south: -23.08, east: -43.09, west: -43.79 },
    descriptionPt:
      "Veja o que fazer no Rio de Janeiro hoje e no fim de semana: rodas de música, encontros na praia, corridas na orla e festas locais.",
  },
  {
    slug: "belo-horizonte",
    name: "Belo Horizonte",
    state: "MG",
    latitude: -19.9167,
    longitude: -43.9345,
    bounds: { north: -19.77, south: -20.06, east: -43.85, west: -44.07 },
    descriptionPt:
      "Encontre eventos abertos em Belo Horizonte: gastronomia, música ao vivo, cultura e rolês comunitários pela cidade.",
  },
  {
    slug: "curitiba",
    name: "Curitiba",
    state: "PR",
    latitude: -25.4284,
    longitude: -49.2733,
    bounds: { north: -25.34, south: -25.65, east: -49.18, west: -49.39 },
    descriptionPt:
      "Descubra encontros, shows, corridas em parques e eventos independentes acontecendo em Curitiba.",
  },
  {
    slug: "florianopolis",
    name: "Florianópolis",
    state: "SC",
    latitude: -27.5954,
    longitude: -48.548,
    bounds: { north: -27.38, south: -27.85, east: -48.35, west: -48.62 },
    descriptionPt:
      "Eventos ao ar livre, trilhas, música, festas e encontros de comunidade acontecendo em Florianópolis.",
  },
  {
    slug: "porto-alegre",
    name: "Porto Alegre",
    state: "RS",
    latitude: -30.0346,
    longitude: -51.2177,
    bounds: { north: -29.93, south: -30.27, east: -51.01, west: -51.31 },
    descriptionPt:
      "Confira a agenda de eventos locais em Porto Alegre: música, esportes na orla, cultura e encontros abertos.",
  },
] as const;

export function findSeoCity(slug: string): SeoCityEntry | undefined {
  return SEO_CITIES.find((c) => c.slug === slug.toLowerCase());
}

export function findSeoCategory(slug: string): SeoCategoryEntry | undefined {
  return SEO_CATEGORIES.find((c) => c.slug === slug.toLowerCase());
}

export function findSeoCategoryById(category: EventCategory): SeoCategoryEntry | undefined {
  return SEO_CATEGORIES.find((c) => c.category === category);
}

export function findSeoTimeSlug(slug: string): SeoTimeEntry | undefined {
  return SEO_TIME_SLUGS.find((t) => t.slug === slug.toLowerCase());
}

/**
 * Returns all canonical programmatic SEO paths for sitemap generation & internal linking.
 */
export function getCoreProgrammaticPaths(): string[] {
  const paths: string[] = ["/eventos"];
  for (const cat of SEO_CATEGORIES) {
    paths.push(`/eventos/${cat.slug}`);
  }
  for (const time of SEO_TIME_SLUGS) {
    paths.push(`/eventos/${time.slug}`);
  }
  for (const city of SEO_CITIES) {
    paths.push(`/eventos/${city.slug}`);
    paths.push(`/eventos/${city.slug}/hoje`);
    paths.push(`/eventos/${city.slug}/fim-de-semana`);
    for (const cat of SEO_CATEGORIES) {
      paths.push(`/eventos/${city.slug}/${cat.slug}`);
    }
  }
  return paths;
}
