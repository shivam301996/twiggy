"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { cancelOrder, getMyFeedback, getOrders, getStoredToken } from "@/lib/api";
import type { FeedbackItem, OrderData } from "@/lib/types";
import { OrderTracker } from "@/components/OrderTracker";
import { ThemeToggle } from "@/components/ThemeToggle";

export default function OrdersPage() {
  const router = useRouter();
  const [orders, setOrders] = useState<OrderData[]>([]);
  const [feedbackByOrderId, setFeedbackByOrderId] = useState<Record<string, FeedbackItem>>({});
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!getStoredToken()) {
      router.replace("/login");
      return;
    }
    Promise.all([getOrders(), getMyFeedback().catch(() => null)])
      .then(([res, fb]) => {
        setOrders(res.orders || []);
        if (fb?.items) {
          const map: Record<string, FeedbackItem> = {};
          for (const item of fb.items) {
            if (item.order_id && !map[item.order_id]) {
              map[item.order_id] = item;
            }
          }
          setFeedbackByOrderId(map);
        }
      })
      .finally(() => setLoading(false));
  }, [router]);

  async function handleCancel(orderId: string, reason = "Cancelled from Order History") {
    const updated = await cancelOrder(orderId, reason);
    setOrders((prev) => prev.map((o) => (o.order_id === orderId ? updated : o)));
  }

  function handleFeedbackSubmitted(orderId: string, fb: FeedbackItem) {
    setFeedbackByOrderId((prev) => ({ ...prev, [orderId]: fb }));
  }

  return (
    <div className="min-h-screen bg-[#FAF9F6] dark:bg-[#0F1115] p-4 sm:p-8">
      <div className="max-w-2xl mx-auto space-y-5">
        <div className="flex items-center justify-between gap-2">
          <Link href="/" className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white">
            <ArrowLeft className="w-3.5 h-3.5" /> Back to Genie
          </Link>
          <ThemeToggle />
        </div>
        <h1 className="text-xl font-bold text-zinc-900 dark:text-zinc-100">Order History</h1>
        {loading ? (
          <p className="text-xs text-zinc-500 dark:text-zinc-400">Loading orders...</p>
        ) : orders.length === 0 ? (
          <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-2xl p-8 text-center text-xs text-zinc-400 dark:text-zinc-500">
            No orders yet. Ask Genie to order something delicious!
          </div>
        ) : (
          <div className="space-y-3">
            {orders.map((o) => (
              <OrderTracker
                key={o.order_id}
                order={o}
                onCancel={handleCancel}
                existingFeedback={feedbackByOrderId[o.order_id] || null}
                onFeedbackSubmitted={handleFeedbackSubmitted}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
