# Expense Tracker

Record spending, set monthly budgets per category, and see where the money goes. Each user sees only their own data. Amounts in different currencies are never added together.

This is the skeleton of the project. Features are added on top of it step by step.

## Structure

```
backend/
  ExpenseTracker.Api/       ASP.NET Core 10 API
    Data/                   entities, database context, migrations
    Features/               one controller per feature
    Infrastructure/         validation, email and other shared code
  ExpenseTracker.Tests/     API tests against a real SQL Server
frontend/                   React, Vite, Tailwind, shadcn/ui
  src/
    components/             shared components, with the basic ones in ui/
    lib/                    API client, queries and helpers
    pages/                  one file per page
    styles/                 theme colours and base styles
docs/                       design
```

The frontend is based on [shadcn-admin](https://github.com/satnaing/shadcn-admin) (MIT).

## Run it

Needs the .NET 10 SDK, Node 24 and SQL Server LocalDB. The API creates its database on first start.

```
dotnet dev-certs https --trust
dotnet run --project backend/ExpenseTracker.Api --launch-profile https
```

In a second terminal:

```
cd frontend
npm install
npm run dev
```

Open http://localhost:5173.
