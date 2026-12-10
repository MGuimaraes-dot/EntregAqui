# EntregAqui

Base de implementação para o repositório privado EntregAqui. O escopo aprovado e o registro de progresso estão em docs/.

## Desenvolvimento

Node 24. Copie .env.example para .env.local e informe URL e chave publicável do Supabase de homologação. Use apenas a chave publicável no frontend. Configure no Supabase Auth a URL do site, as URLs do aplicativo e a URL com ?recovery=1 para recuperação. Habilite confirmação de e-mail, configure SMTP e valide inscrição, sessão, recuperação e MFA no ambiente.

```sh
npm ci
npm test
npm run build
npm run dev
```

## Banco

Aplique as migrations de supabase/migrations em ordem no Supabase de homologação. Pelo celular, abra cada SQL no Editor SQL e execute um por vez. Depois execute os testes SQL de supabase/tests com conexão administrativa de homologação. Eles inserem contas fictícias e revertem a transação ao final. O teste npm usa PostgreSQL embutido com substitutos para as funções Auth e Storage.

Para provisionar o primeiro proprietário, crie e confirme sua conta via Auth. Confirme o UUID na lista de usuários do projeto e execute no SQL Editor administrativo, substituindo o parâmetro pelo UUID verificado:

```sql
insert into public.ea_user_roles (user_id, role_code)
values ('UUID-DA-CONTA-CONFIRMADA', 'owner')
on conflict do nothing;
```

Entre com essa conta, configure o autenticador e valide o código. A permissão de cidades é verificada pelo banco em cada operação.

## Contenção no Supabase legado

Como o site antigo nunca operou, aplique ops/01_conter_legado.sql ao projeto chega-rapido para suspender o acesso dos clientes às sete tabelas e restringir as políticas de Storage. No painel Storage, altere documentos, motoboys, fotos-motoboys e lojas para privados. A alteração de visibilidade é necessária para bloquear URLs públicas. Verifique os dois controles depois. O SQL preserva os registros e as políticas anteriores e adiciona restrições. Ele não publica o novo aplicativo.

## Produção

Usar a branch main como destino após revisão. O build pode ser gerado com as variáveis públicas do projeto correto. A versão atual entrega acesso, perfil, MFA e cidades. Consulte docs/PROGRESSO.md para as partes a implementar antes da entrada em operação.
