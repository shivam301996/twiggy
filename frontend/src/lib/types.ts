export type DietType = "general" | "veg" | "jain" | "eggetarian" | "nonveg";

export type PaymentMethod = "UPI" | "CARD" | "COD" | "NETBANKING" | "WALLET";

export interface RefundBreakdown {
  amount_debited: number;
  gst_deducted: number;
  delivery_handling_fee_deducted: number;
  order_gst: number;
  order_delivery_handling_fee: number;
  amount_returned: number;
  refund_channel: string;
  refund_eta: string;
  refund_status: string;
}

export interface UserProfile {
  user_id: string;
  email: string;
  name: string;
  is_eval: boolean;
  address: string;
  phone?: string | null;
  city: string;
  lat: number;
  lng: number;
  diet: DietType;
  allergens: string[];
  default_budget: number;
  onboarding_completed?: boolean;
}

export interface CartItem {
  dish_id: string;
  name: string;
  restaurant_id?: string;
  restaurant_name?: string;
  quantity: number;
  unit_price: number;
  line_total: number;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  safe_for_user: boolean;
  notes?: string;
}

export interface RestaurantRef {
  id: string;
  name: string;
  city: string;
  is_open: boolean;
  distance_km: number;
  is_far?: boolean;
  distance_threshold_km?: number;
  distance_warning?: string | null;
}

export interface CartData {
  cart_id: string;
  restaurant: RestaurantRef | null;
  restaurants?: RestaurantRef[];
  is_multi_restaurant?: boolean;
  items: CartItem[];
  subtotal: number;
  taxes: number;
  delivery_fee: number;
  total: number;
  estimated_eta_mins: number | null;
  default_budget: number;
  budget_exceeded: boolean;
  requires_high_value_ack: boolean;
}

export interface PreviewData {
  confirmation_id: string;
  expires_at: string;
  restaurant: CartData["restaurant"];
  restaurants?: RestaurantRef[];
  is_multi_restaurant?: boolean;
  delivery_address: string;
  items: CartItem[];
  subtotal: number;
  taxes: number;
  delivery_fee: number;
  total: number;
  estimated_eta_mins: number;
  budget_exceeded: boolean;
  requires_high_value_ack: boolean;
  requires_distance_ack?: boolean;
  warnings: string[];
  prompt_for_user: string;
}

export interface OrderEvent {
  status: string;
  message: string;
  created_at: string;
}

export interface OrderData {
  order_id: string;
  restaurant_id: string;
  restaurant_name: string;
  restaurant_names?: string[];
  is_multi_restaurant?: boolean;
  confirmation_id: string;
  status: "PLACED" | "ACCEPTED" | "PREPARING" | "OUT_FOR_DELIVERY" | "DELIVERED" | "CANCELLED";
  subtotal: number;
  taxes: number;
  delivery_fee: number;
  total: number;
  payment_method?: PaymentMethod | null;
  payment_method_label?: string | null;
  refund_amount?: number | null;
  refund_channel?: string | null;
  refund_status?: string | null;
  refund_eta?: string | null;
  refund_breakdown?: RefundBreakdown | null;
  delivery_eta_mins: number;
  delivery_address: string;
  items: CartItem[];
  placed_at: string;
  cancelled_at?: string | null;
  cancel_reason?: string | null;
  events: OrderEvent[];
}

export interface ToolTraceEntry {
  id: string;
  tool: string;
  args: Record<string, unknown>;
  status: "running" | "ok" | "blocked";
  duration_ms?: number;
  summary?: string;
  error?: { code: string; message: string } | null;
}

export interface DishChoice {
  dish_id: string;
  dish_name: string;
  price: number;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  eta_mins: number;
  rating: number;
  restaurant_id: string;
  restaurant_name: string;
  cuisine: string;
  distance_km: number;
  is_far: boolean;
  distance_warning?: string | null;
}

export interface ChatTurn {
  id: string;
  role: "user" | "assistant";
  content: string;
  choices?: DishChoice[] | null;
  inlineCart?: boolean;
  cartStep?: CartData | null;
  step?: "choose_dish" | "cart_ready" | "payment_preview" | "order_placed" | "unavailable" | "invalid_prompt" | null;
  unavailableMessage?: string | null;
  preview?: PreviewData | null;
  order?: OrderData | null;
}

export interface SuggestionsData {
  city: string;
  time_period: string;
  ist_hour: number;
  weather: {
    temperature_c: number;
    weather_code?: number;
    condition: string;
    source: string;
  };
  greeting: string;
  quick_prompts: string[];
}

export const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"] as const;
export const ALLERGEN_OPTIONS = [
  "peanut",
  "dairy",
  "gluten",
  "soy",
  "tree_nut",
  "egg",
  "shellfish",
] as const;

export type FeedbackCategory = "general" | "order" | "bug" | "feature" | "food_quality" | "delivery" | "other";

export interface FeedbackItem {
  id: string;
  order_id?: string | null;
  category: FeedbackCategory;
  rating: number | null;
  subject: string;
  message: string;
  created_at: string;
}

export interface ForgotPasswordResponse {
  ok: boolean;
  message: string;
  reset_delivery: "email" | "demo";
  expires_in_minutes: number;
  demo_reset_code: string | null;
}

export interface SupportEmailItem {
  id: string;
  to_email: string;
  from_email: string;
  order_id: string | null;
  subject: string;
  body: string;
  status: string;
  created_at: string;
}

export interface SupportAssistantResponse {
  reply: string;
  source: "llm" | "db_grounded";
  recent_order_id: string | null;
  cancellable_order_id: string | null;
}
