import { readMedia } from "../../../rental/media";
export async function GET(
  _: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  return readMedia((await params).id, false);
}
