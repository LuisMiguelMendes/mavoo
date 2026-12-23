# Mavoo

Cardápio digital para bares e restaurantes, aberto por QR Code ou NFC. Cada casa tem página, cardápio e painel próprios, com pedidos ligados à mesa.

**Stack:** React, TypeScript, Vite, Tailwind CSS e Supabase (Auth, PostgreSQL, Storage, Edge Functions)

## O que faz

- **Cliente:** página de links, cardápio, comanda, Wi-Fi e avaliação da casa
- **Pedidos por mesa:** só entram com o QR Code da mesa, e o painel mede o tempo de preparo de cada item
- **Painel do restaurante:** produtos, adicionais, promoções, mesas, horários, identidade visual e equipe com permissões
- **Super Admin:** restaurantes, planos, domínios, funcionalidades e auditoria
- **Cinco modelos de cardápio:** clássico, bar, hamburgueria, pizzaria e premium

## Isolamento entre restaurantes

Todos os restaurantes usam o mesmo banco, separados por `restaurant_id` e Row Level Security. As permissões valem no PostgreSQL, não só na interface: um funcionário só altera as áreas liberadas para ele.

## Rodando

```bash
npm install
cp .env.example .env   # URL e chave pública do seu projeto Supabase
npm run dev
```

Aplique os arquivos de `supabase/migrations` em ordem. A função `domains` é opcional: sem ela, os domínios são configurados manualmente.

## Testes

```bash
npm test
```

São 41 testes, de horários, comanda, domínios e escolha do modelo de cardápio.

## Rotas

| Rota | Tela |
|---|---|
| `/r/:slug` | página e cardápio do restaurante |
| `/t/:token` | acesso pela mesa |
| `/painel` | painel do restaurante |
| `/admin` | Super Admin |
