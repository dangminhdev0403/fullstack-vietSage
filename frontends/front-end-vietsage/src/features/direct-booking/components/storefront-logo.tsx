import Image from "next/image";
import logo from "../assets/booking-logo-mark.webp";

export function StorefrontLogo({
  size,
  className,
}: {
  size: number;
  className: string;
}) {
  return (
    <Image
      src={logo}
      alt="VietSage Booking"
      width={size}
      height={size}
      className={className}
      unoptimized
    />
  );
}
