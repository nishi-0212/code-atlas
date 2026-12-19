/* A small invented online shop, used by "Try the sample project". */
export const SAMPLE: Record<string, string> = {
'package.json': '{ "name": "sample-shop", "main": "src/server.ts" }',
'README.md': '# Sample shop\n\nA small invented online shop with a web page, an API and a sales report script. It exists to show what this app can find.\n',
'src/server.ts': `import express from 'express';
import { productRoutes } from './api/products';
import { orderRoutes } from './api/orders';
import { connect } from './data/db';
import { log } from './shared/log';

export async function start(port: number) {
  await connect();
  const app = express();
  app.use('/products', productRoutes());
  app.use('/orders', orderRoutes());
  app.listen(port, () => log('listening on ' + port));
}
start(3000);
`,
'src/api/products.ts': `import { Router } from 'express';
import { listProducts, getProduct } from '../services/catalog';

export function productRoutes() {
  const r = Router();
  r.get('/', async (req, res) => res.json(await listProducts(req.query.q)));
  r.get('/:id', async (req, res) => {
    const p = await getProduct(req.params.id);
    if (!p) return res.status(404).end();
    res.json(p);
  });
  return r;
}
`,
'src/api/orders.ts': `import { Router } from 'express';
import { placeOrder, cancelOrder } from '../services/orders';
import { requireUser } from './auth';

export function orderRoutes() {
  const r = Router();
  r.post('/', async (req, res) => res.json(await placeOrder(requireUser(req), req.body)));
  r.delete('/:id', async (req, res) => res.json(await cancelOrder(requireUser(req), req.params.id)));
  return r;
}
`,
'src/api/auth.ts': `import jwt from 'jsonwebtoken';

export function requireUser(req: any) {
  const token = req.headers.authorization?.split(' ')[1];
  if (!token) throw new Error('Not signed in');
  return jwt.verify(token, process.env.JWT_SECRET!);
}
`,
'src/services/catalog.ts': `import { query } from '../data/db';
import type { Product } from '../shared/types';
import { reservedStock } from './orders';

export async function listProducts(search?: unknown): Promise<Product[]> {
  return search ? query('select * from products where name like ?', [search]) : query('select * from products');
}
export async function getProduct(id: string): Promise<Product> {
  const [p] = await query('select * from products where id = ?', [id]);
  if (p) p.stock -= await reservedStock(id);
  return p;
}
`,
'src/services/orders.ts': `import { query } from '../data/db';
import { getProduct } from './catalog';
import { priceOrder } from './pricing';
import { notify } from './notify';
import type { Order, User } from '../shared/types';

export async function placeOrder(user: User, order: Order) {
  for (const line of order.lines) {
    const p = await getProduct(line.productId);
    if (!p || p.stock < line.qty) throw new Error('Out of stock');
  }
  const total = priceOrder(order, user);
  await query('insert into orders values (?, ?)', [user.id, total]);
  notify(user, 'Order placed');
  return { total };
}
export async function cancelOrder(user: User, id: string) {
  await query('delete from orders where id = ? and user = ?', [id, user.id]);
  notify(user, 'Order cancelled');
}
export async function reservedStock(productId: string): Promise<number> {
  const [row] = await query('select sum(qty) as n from lines where product = ?', [productId]);
  return row?.n ?? 0;
}
`,
'src/services/pricing.ts': `import type { Order, User } from '../shared/types';
import { round } from '../shared/money';

export function priceOrder(order: Order, user: User): number {
  let total = 0;
  for (const l of order.lines) {
    let price = l.price;
    if (l.qty >= 100) price *= 0.8;
    else if (l.qty >= 50) price *= 0.9;
    else if (l.qty >= 10) price *= 0.95;
    if (l.onSale && !l.clearance) price *= 0.9;
    total += price * l.qty;
  }
  if (user.level === 'gold' || user.level === 'staff') total *= user.level === 'staff' ? 0.7 : 0.9;
  if (order.coupon) {
    switch (order.coupon.kind) {
      case 'percent': total *= 1 - order.coupon.value / 100; break;
      case 'fixed': total -= order.coupon.value; break;
      case 'shipping': if (total > 20) total -= 5; break;
    }
  }
  return round(total < 0 ? 0 : total);
}
`,
'src/services/notify.ts': `import { log } from '../shared/log';
import { cancelOrder } from './orders';

export function notify(user: any, text: string) {
  if (!user.email) return log('no address for ' + user.id);
  log('mail to ' + user.id + ': ' + text);
}
export function handleReply(user: any, body: string) {
  if (body.trim().toLowerCase() === 'cancel') return cancelOrder(user, body);
}
`,
'src/data/db.ts': `import mysql from 'mysql2';
import { log } from '../shared/log';

let pool: any;
export async function connect() { pool = mysql.createPool(process.env.DATABASE_URL!); }
export async function query(sql: string, args: unknown[] = []): Promise<any[]> {
  log(sql);
  return pool.promise().query(sql, args);
}
`,
'src/shared/log.ts': `export const log = (text: string) => console.log(new Date().toISOString(), text);
`,
'src/shared/money.ts': `export const round = (n: number) => Math.round(n * 100) / 100;
export const format = (n: number) => '$' + round(n).toFixed(2);
`,
'src/shared/types.ts': `export interface Product { id: string; name: string; price: number; stock: number }
export interface Line { productId: string; qty: number; price: number; onSale?: boolean; clearance?: boolean }
export interface Order { lines: Line[]; coupon?: { kind: string; value: number } }
export interface User { id: string; email?: string; level?: string }
`,
'src/shared/legacyTax.ts': `// Nothing imports this any more.
export function tax(amount: number, country: string) { return country === 'DE' ? amount * 0.19 : amount * 0.2; }
`,
'web/App.tsx': `import { useState } from 'react';
import { ProductList } from './components/ProductList';
import { Cart } from './components/Cart';

export default function App() {
  const [items, setItems] = useState([]);
  return <main><ProductList onAdd={p => setItems([...items, p])} /><Cart items={items} /></main>;
}
`,
'web/components/ProductList.tsx': `import { useEffect, useState } from 'react';
import { Price } from './Price';
import { Spinner } from './Spinner';

export function ProductList({ onAdd }) {
  const [list, setList] = useState(null);
  useEffect(() => { fetch('/products').then(r => r.json()).then(setList); }, []);
  if (!list) return <p>Loading</p>;
  return <ul>{list.map(p => <li key={p.id}>{p.name} <Price value={p.price} /><button onClick={() => onAdd(p)}>Add</button></li>)}</ul>;
}
`,
'web/components/Cart.tsx': `import { Price } from './Price';

export function Cart({ items }) {
  const total = items.reduce((sum, i) => sum + i.price, 0);
  return items.length ? <aside>{items.length} items, <Price value={total} /></aside> : <aside>Your cart is empty</aside>;
}
`,
'web/components/Price.tsx': `import { format } from '../../src/shared/money';
export const Price = ({ value }) => <b>{format(value)}</b>;
`,
'scripts/report.py': `import csv
import sys
from sales import load, group_by_day


def main(path):
    rows = load(path)
    writer = csv.writer(sys.stdout)
    for day, total in group_by_day(rows).items():
        writer.writerow([day, total])


if __name__ == "__main__":
    main(sys.argv[1])
`,
'scripts/sales.py': `import csv


def load(path):
    with open(path) as f:
        return [r for r in csv.DictReader(f) if r["status"] != "cancelled"]


def group_by_day(rows):
    days = {}
    for r in rows:
        days[r["day"]] = days.get(r["day"], 0) + float(r["total"])
    return days
`
};
