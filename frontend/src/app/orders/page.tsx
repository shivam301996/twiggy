"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { cancelOrder, getOrders, getStoredToken } from "@/lib/api";
import type { OrderData } from "@/lib/types";
import { OrderTracker } from "@/components/OrderTracker";

export default function OrdersPage() {
  const router = useRouter();
  const [orders, setOrders] = useState<OrderData[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!getStoredToken()) {
      router.replace("/login");
      return;
    }
    getOrders()
      .then((res) => setOrders(res.orders || []))
      .finally(() => setLoading(false));
  }, [router]);

  async function handleCancel(orderId: string) {
    const updated = await cancelOrder(orderId);
    setOrders((prev) => prev.map((o) => (o.order_id === orderId ? updated : o)));
  }

  return (
    <div className="min-h-screen bg-[#FAF9F6] p-4 sm:p-8">
      <div className="max-w-2xl mx-auto space-y-5">
        <Link href="/" className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-600 hover:text-zinc-900">
          <ArrowLeft className="w-3.5 h-3.5" /> Back to Genie
        </Link>
        <h1 className="text-xl font-bold text-zinc-900">Order History</h1>
        {loading ? (
          <p className="text-xs text-zinc-500">Loading orders...</p>
        ) : orders.length === 0 ? (
          <div className="bg-white border border-zinc-200 rounded-2xl p-8 text-center text-xs text-zinc-400">
            No orders yet. Ask Genie to order something delicious!
          </div>
        ) : (
          <div className="space-y-3">
            {orders.map((o) => (
              <OrderTracker key={o.order_id} order={o} onCancel={handleCancel} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
