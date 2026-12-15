/**
 * GristBlocks — pièces jointes : décodage `["L", 34]`, URL et métadonnées.
 */
import {
  attachmentUrl,
  buildAttachmentMetaMap,
  collectAttachmentIds,
  decodeAttachmentIds,
  imageAttachmentIds,
  isImageAttachment,
  pickAttachment,
} from "./gbAttachments";

describe("decodeAttachmentIds", () => {
  test("forme mesurée fetchTable : [\"L\", 34, 35]", () => {
    expect(decodeAttachmentIds(["L", 34, 35])).toEqual([34, 35]);
  });

  test("tableau nu et identifiant seul", () => {
    expect(decodeAttachmentIds([34])).toEqual([34]);
    expect(decodeAttachmentIds(34)).toEqual([34]);
    expect(decodeAttachmentIds("34")).toEqual([34]);
  });

  test("valeurs invalides ignorées", () => {
    expect(decodeAttachmentIds(null)).toEqual([]);
    expect(decodeAttachmentIds([])).toEqual([]);
    expect(decodeAttachmentIds(["L"])).toEqual([]);
    expect(decodeAttachmentIds(["L", "x", 0, -1, 2.5])).toEqual([]);
    expect(decodeAttachmentIds("L")).toEqual([]);
  });
});

describe("attachmentUrl", () => {
  test("construit l'URL officielle et encode le jeton", () => {
    expect(attachmentUrl("https://grist.test/o/docs/", "a+b/c=", 34)).toBe(
      "https://grist.test/o/docs/attachments/34/download?auth=a%2Bb%2Fc%3D"
    );
  });
});

describe("isImageAttachment", () => {
  test("type mime ou hauteur d'image", () => {
    expect(isImageAttachment({ fileType: "image/png", imageHeight: 0 })).toBe(true);
    expect(isImageAttachment({ fileType: "", imageHeight: 200 })).toBe(true);
    expect(isImageAttachment({ fileType: "application/pdf", imageHeight: 0 })).toBe(false);
    expect(isImageAttachment(undefined)).toBe(false);
  });
});

describe("buildAttachmentMetaMap", () => {
  test("colonne → tableau, nom/type/hauteur", () => {
    const map = buildAttachmentMetaMap({
      id: [1, 2],
      fileName: ["logo.png", "doc.pdf"],
      fileType: ["image/png", "application/pdf"],
      imageHeight: [100, 0],
    });
    expect(map.get(1)).toEqual({
      id: 1,
      fileName: "logo.png",
      fileType: "image/png",
      imageHeight: 100,
      fileSize: 0,
    });
    expect(map.get(2)?.fileName).toBe("doc.pdf");
  });

  test("tolérance : lignes [{id, fileName, …}]", () => {
    const map = buildAttachmentMetaMap([
      { id: 3, fileName: "photo.jpg", fileType: "image/jpeg", imageHeight: 50 },
    ]);
    expect(map.get(3)).toEqual({
      id: 3,
      fileName: "photo.jpg",
      fileType: "image/jpeg",
      imageHeight: 50,
      fileSize: 0,
    });
  });

  test("métadonnées partielles : nom de repli", () => {
    const map = buildAttachmentMetaMap({ id: [7], fileName: [""] });
    expect(map.get(7)).toEqual({
      id: 7,
      fileName: "pièce jointe #7",
      fileType: "",
      imageHeight: 0,
      fileSize: 0,
    });
  });
});

describe("collectAttachmentIds", () => {
  test("déduplique en conservant l'ordre", () => {
    const rows = [
      { logo: ["L", 3, 1] },
      { logo: ["L", 1, 2] },
      { logo: null },
    ];
    expect(collectAttachmentIds(rows, "logo")).toEqual([3, 1, 2]);
  });
});

describe("imageAttachmentIds / pickAttachment", () => {
  const meta = buildAttachmentMetaMap({
    id: [1, 2, 3],
    fileName: ["a.png", "b.pdf", "c.jpg"],
    fileType: ["image/png", "application/pdf", "image/jpeg"],
    imageHeight: [10, 0, 20],
  });

  test("filtre les images", () => {
    expect(imageAttachmentIds([1, 2, 3], meta)).toEqual([1, 3]);
  });

  test("métadonnées absentes : on tente tout", () => {
    expect(imageAttachmentIds([1, 2], new Map())).toEqual([1, 2]);
  });

  test("index borné", () => {
    expect(pickAttachment([1, 3], 0)).toBe(1);
    expect(pickAttachment([1, 3], 1)).toBe(3);
    expect(pickAttachment([1, 3], 99)).toBe(3);
    expect(pickAttachment([1, 3], -5)).toBe(1);
    expect(pickAttachment([], 0)).toBeUndefined();
  });
});
